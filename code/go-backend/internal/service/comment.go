// Package service · 社区评论（单层），对应 Node 版 comment.service.js。
package service

import (
	"fmt"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/dfa"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	// ParentPost 评论父类型：帖子
	ParentPost = 1
	// ParentReview 评论父类型：评价
	ParentReview = 2
)

// CommentService 评论服务
type CommentService struct {
	db  *store.DB
	dfa *dfa.Dfa
}

// NewCommentService 构造
func NewCommentService(db *store.DB, d *dfa.Dfa) *CommentService {
	return &CommentService{db: db, dfa: d}
}

// resolveCommentTable 解析实际可用的评论表
func (s *CommentService) resolveCommentTable() string {
	if schema.HasTable(s.db, "post_comment") {
		return "post_comment"
	}
	if schema.HasTable(s.db, "review_reply") &&
		schema.HasColumn(s.db, "review_reply", "parent_type") &&
		schema.HasColumn(s.db, "review_reply", "parent_id") {
		return "review_reply"
	}
	return ""
}

func (s *CommentService) activeCond(table, alias string) string {
	prefix := ""
	if alias != "" {
		prefix = alias + "."
	}
	conds := []string{}
	if schema.HasColumn(s.db, table, "deleted_at") {
		conds = append(conds, prefix+"deleted_at IS NULL")
	}
	if schema.HasColumn(s.db, table, "status") {
		conds = append(conds, prefix+"status = 0")
	}
	if len(conds) == 0 {
		return ""
	}
	return " AND " + strings.Join(conds, " AND ")
}

// loadParent 校验父对象存在，返回其作者
func (s *CommentService) loadParent(parentType int, parentID int64) (int64, bool, error) {
	if parentType != ParentPost && parentType != ParentReview {
		return 0, false, response.Invalid("parentType 不合法")
	}
	if parentID <= 0 {
		return 0, false, response.Invalid("父对象 ID 不合法")
	}
	if parentType == ParentReview {
		row, err := s.db.QueryOne("SELECT id, user_id FROM review WHERE id = ?", parentID)
		if err != nil {
			return 0, false, err
		}
		if row == nil {
			return 0, false, response.NotFound("评价不存在")
		}
		return asInt64(row["user_id"]), true, nil
	}
	if !schema.HasTable(s.db, "post") {
		return 0, false, nil
	}
	deleted := ""
	if schema.HasColumn(s.db, "post", "deleted_at") {
		deleted = " AND deleted_at IS NULL"
	}
	row, err := s.db.QueryOne("SELECT id, user_id FROM post WHERE id = ?"+deleted, parentID)
	if err != nil {
		return 0, false, err
	}
	if row == nil {
		return 0, false, response.NotFound("帖子不存在")
	}
	return asInt64(row["user_id"]), true, nil
}

// ListComments 评论列表（按时间正序，含作者信息与是否本人）
func (s *CommentService) ListComments(parentType int, parentID int64, viewerID *int64) (map[string]interface{}, error) {
	if parentID <= 0 {
		return nil, response.Invalid("父对象 ID 不合法")
	}
	if parentType != ParentPost && parentType != ParentReview {
		return nil, response.Invalid("parentType 不合法")
	}
	table := s.resolveCommentTable()
	if table == "" {
		return map[string]interface{}{"available": false, "list": []interface{}{}, "total": 0}, nil
	}
	_, available, err := s.loadParent(parentType, parentID)
	if err != nil {
		return nil, err
	}
	if !available {
		return map[string]interface{}{"available": false, "list": []interface{}{}, "total": 0}, nil
	}
	hasReplyTo := schema.HasColumn(s.db, table, "reply_to_comment_id")
	replySelect := "NULL AS reply_to_comment_id"
	if hasReplyTo {
		replySelect = "c.reply_to_comment_id"
	}
	cond := s.activeCond(table, "c")
	rows, err := s.db.Query(
		"SELECT c.id, c.user_id, c.content, "+replySelect+", c.created_at,\n"+
			"       u.nickname, u.avatar, u.avatar_object_key\n"+
			"FROM `"+table+"` c JOIN `user` u ON u.id = c.user_id\n"+
			"WHERE c.parent_type = ? AND c.parent_id = ?"+cond+"\n"+
			"ORDER BY c.created_at ASC, c.id ASC LIMIT 200",
		parentType, parentID)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		var replyTo interface{}
		if r["reply_to_comment_id"] != nil {
			replyTo = store.ToInt(r["reply_to_comment_id"])
		}
		isMine := false
		if viewerID != nil {
			isMine = asInt64(r["user_id"]) == *viewerID
		}
		list = append(list, map[string]interface{}{
			"id": r["id"], "user_id": asInt64(r["user_id"]), "nickname": r["nickname"],
			"avatar": store.ToInt(r["avatar"]), "avatar_object_key": nullIfEmpty(r["avatar_object_key"]),
			"content": r["content"], "reply_to_comment_id": replyTo,
			"is_mine": isMine, "created_at": r["created_at"],
		})
	}
	return map[string]interface{}{"available": true, "list": list, "total": len(list)}, nil
}

// CreateComment 发表评论（机审掩码；单层化回复；被评论人通知）
func (s *CommentService) CreateComment(userID int64, parentType int, parentID int64, content string, replyTo interface{}) (map[string]interface{}, error) {
	if parentType != ParentPost && parentType != ParentReview {
		return nil, response.Invalid("parentType 不合法")
	}
	if parentID <= 0 {
		return nil, response.Invalid("父对象 ID 不合法")
	}
	table := s.resolveCommentTable()
	if table == "" {
		return nil, response.Unavailable("评论功能暂未开放（数据表待建）")
	}
	parentUser, available, err := s.loadParent(parentType, parentID)
	if err != nil {
		return nil, err
	}
	if !available {
		return nil, response.Unavailable("社区帖子暂未开放（数据表待建）")
	}
	content = strings.TrimSpace(content)
	if content == "" {
		return nil, response.Invalid("评论内容 不能为空")
	}
	if len([]rune(content)) > 300 {
		return nil, response.Invalid("评论内容 不能超过 300 字")
	}

	hasReplyTo := schema.HasColumn(s.db, table, "reply_to_comment_id")
	var replyToID interface{}
	if replyTo != nil && str(replyTo) != "" {
		f, ok := toNumber(replyTo)
		if !ok || !isInt(f) || f <= 0 {
			return nil, response.Invalid("replyToCommentId 不合法")
		}
		targetID := int64(f)
		selectReply := ""
		if hasReplyTo {
			selectReply = ", reply_to_comment_id"
		}
		target, err := s.db.QueryOne(
			"SELECT id, user_id, parent_type, parent_id"+selectReply+" FROM `"+table+"` WHERE id = ?"+s.activeCond(table, ""),
			targetID)
		if err != nil {
			return nil, err
		}
		if target == nil || store.ToInt(target["parent_type"]) != parentType || store.ToInt(target["parent_id"]) != int(parentID) {
			return nil, response.NotFound("被回复的评论不存在")
		}
		// 单层评论：回复二级评论时挂到根评论
		if hasReplyTo && target["reply_to_comment_id"] != nil {
			replyToID = target["reply_to_comment_id"]
		} else {
			replyToID = targetID
		}
	}

	// DFA 掩码后发布（评论无独立人工队列）
	masked := content
	if s.dfa != nil {
		masked = s.dfa.Scan(content).Masked
	}
	names := []string{"user_id", "content", "parent_type", "parent_id", "status"}
	values := []interface{}{userID, masked, parentType, parentID, 0}
	if hasReplyTo {
		names = append(names, "reply_to_comment_id")
		values = append(values, replyToID)
	}
	holes := make([]string, len(names))
	for i := range holes {
		holes[i] = "?"
	}
	res, err := s.db.Exec("INSERT INTO `"+table+"` ("+strings.Join(names, ", ")+") VALUES ("+strings.Join(holes, ", ")+")", values...)
	if err != nil {
		return nil, err
	}
	commentID, _ := res.LastInsertId()

	// 同步帖子评论数（列表/推荐排序直接读冗余计数）
	if parentType == ParentPost && schema.HasTable(s.db, "post") {
		if _, err := s.db.Exec(
			"UPDATE post SET comment_count = (SELECT COUNT(*) FROM `"+table+"` "+
				"WHERE parent_type = 1 AND parent_id = ? AND (status = 0 OR status IS NULL) AND deleted_at IS NULL) WHERE id = ?",
			parentID, parentID); err != nil {
			return nil, err
		}
	}

	// 被评论人通知：父对象作者 + 被回复评论作者（去重、跳过本人）
	recipients := map[int64]bool{}
	if parentUser != 0 && parentUser != userID {
		recipients[parentUser] = true
	}
	if replyToID != nil {
		target, err := s.db.QueryOne("SELECT user_id FROM `"+table+"` WHERE id = ?", replyToID)
		if err == nil && target != nil && asInt64(target["user_id"]) != userID {
			recipients[asInt64(target["user_id"])] = true
		}
	}
	if len(recipients) > 0 {
		me, _ := s.db.QueryOne("SELECT nickname FROM `user` WHERE id = ?", userID)
		name := "有同学"
		if me != nil {
			name = asString(me["nickname"])
		}
		refType := "post"
		if parentType == ParentReview {
			refType = "review"
		}
		text := truncateRunes(masked, 60)
		for to := range recipients {
			_ = CreateNotification(s.db, to, "interaction", "收到新评论",
				fmt.Sprintf("%s 评论了你：%s", name, text), refType, parentID)
		}
	}
	return map[string]interface{}{"id": commentID, "status": 0}, nil
}

// DeleteComment 删除自己的评论（软删除优先）
func (s *CommentService) DeleteComment(userID, commentID int64) (map[string]interface{}, error) {
	if commentID <= 0 {
		return nil, response.Invalid("评论 ID 不合法")
	}
	table := s.resolveCommentTable()
	if table == "" {
		return nil, response.Unavailable("评论功能暂未开放（数据表待建）")
	}
	row, err := s.db.QueryOne("SELECT id, user_id FROM `"+table+"` WHERE id = ?"+s.activeCond(table, ""), commentID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("评论不存在")
	}
	if asInt64(row["user_id"]) != userID {
		return nil, response.Forbidden("只能删除自己的评论")
	}
	parent, _ := s.db.QueryOne("SELECT parent_type, parent_id FROM `"+table+"` WHERE id = ?", commentID)
	if schema.HasColumn(s.db, table, "deleted_at") {
		sets := "deleted_at = NOW()"
		if schema.HasColumn(s.db, table, "status") {
			sets += ", status = 1"
		}
		if _, err := s.db.Exec("UPDATE `"+table+"` SET "+sets+" WHERE id = ?", commentID); err != nil {
			return nil, err
		}
	} else {
		if _, err := s.db.Exec("DELETE FROM `"+table+"` WHERE id = ?", commentID); err != nil {
			return nil, err
		}
	}
	if parent != nil && store.ToInt(parent["parent_type"]) == ParentPost && schema.HasTable(s.db, "post") {
		pid := int64(store.ToInt(parent["parent_id"]))
		if _, err := s.db.Exec(
			"UPDATE post SET comment_count = (SELECT COUNT(*) FROM `"+table+"` "+
				"WHERE parent_type = 1 AND parent_id = ? AND (status = 0 OR status IS NULL) AND deleted_at IS NULL) WHERE id = ?",
			pid, pid); err != nil {
			return nil, err
		}
	}
	return map[string]interface{}{"id": commentID}, nil
}
