// Package service · 关注关系（对应 Node 版 follow.service.js）。
// 同一关注对唯一去重，取关软删除，列表含互关标记。
package service

import (
	"database/sql"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// FollowService 关注服务
type FollowService struct {
	db *store.DB
}

// NewFollowService 构造
func NewFollowService(db *store.DB) *FollowService {
	return &FollowService{db: db}
}

func (s *FollowService) tableReady() bool {
	return schema.HasTable(s.db, "follow_relation") &&
		schema.HasColumn(s.db, "follow_relation", "follower_id") &&
		schema.HasColumn(s.db, "follow_relation", "followee_id")
}

func (s *FollowService) activeCond(alias string) string {
	if schema.HasColumn(s.db, "follow_relation", "deleted_at") {
		return " AND " + alias + ".deleted_at IS NULL"
	}
	return ""
}

// Follow 关注某人（已关注幂等；已取关复活原关系行）
func (s *FollowService) Follow(userID, targetID int64) (map[string]interface{}, error) {
	if targetID <= 0 {
		return nil, response.Invalid("用户 ID 不合法")
	}
	if targetID == userID {
		return nil, response.Invalid("不能关注自己")
	}
	if !s.tableReady() {
		return nil, response.Unavailable("关注功能暂未开放（数据表待建）")
	}
	target, err := s.db.QueryOne("SELECT id FROM `user` WHERE id = ?", targetID)
	if err != nil {
		return nil, err
	}
	if target == nil {
		return nil, response.NotFound("用户不存在")
	}
	hasDeleted := schema.HasColumn(s.db, "follow_relation", "deleted_at")
	var active store.Row
	if hasDeleted {
		active, err = s.db.QueryOne(
			"SELECT id FROM follow_relation WHERE follower_id = ? AND followee_id = ? AND deleted_at IS NULL LIMIT 1",
			userID, targetID)
	} else {
		active, err = s.db.QueryOne(
			"SELECT id FROM follow_relation WHERE follower_id = ? AND followee_id = ? LIMIT 1", userID, targetID)
	}
	if err != nil {
		return nil, err
	}
	if active != nil {
		return map[string]interface{}{"followed": true, "already": true}, nil
	}
	// 取关过的关系行复活（valid_flag 为生成列，只随 deleted_at 变化）
	if hasDeleted {
		res, err := s.db.Exec(
			"UPDATE follow_relation SET deleted_at = NULL WHERE follower_id = ? AND followee_id = ? AND deleted_at IS NOT NULL",
			userID, targetID)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			return map[string]interface{}{"followed": true, "already": false}, nil
		}
	}
	if _, err := s.db.Exec("INSERT INTO follow_relation (follower_id, followee_id) VALUES (?, ?)", userID, targetID); err != nil {
		if isDuplicateKey(err) {
			return map[string]interface{}{"followed": true, "already": true}, nil
		}
		return nil, err
	}
	return map[string]interface{}{"followed": true, "already": false}, nil
}

// Unfollow 取关（未关注 404）
func (s *FollowService) Unfollow(userID, targetID int64) (map[string]interface{}, error) {
	if targetID <= 0 {
		return nil, response.Invalid("用户 ID 不合法")
	}
	if targetID == userID {
		return nil, response.Invalid("不能取关自己")
	}
	if !s.tableReady() {
		return nil, response.Unavailable("关注功能暂未开放（数据表待建）")
	}
	var res sql.Result
	var err error
	if schema.HasColumn(s.db, "follow_relation", "deleted_at") {
		res, err = s.db.Exec(
			"UPDATE follow_relation SET deleted_at = NOW() WHERE follower_id = ? AND followee_id = ? AND deleted_at IS NULL",
			userID, targetID)
	} else {
		res, err = s.db.Exec("DELETE FROM follow_relation WHERE follower_id = ? AND followee_id = ?", userID, targetID)
	}
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, response.NotFound("尚未关注该用户")
	}
	return map[string]interface{}{"followed": false}, nil
}

// FollowStatus 关注状态
func (s *FollowService) FollowStatus(userID, targetID int64) (map[string]interface{}, error) {
	ready := s.tableReady()
	if targetID <= 0 || targetID == userID {
		return map[string]interface{}{"followed": false, "available": ready}, nil
	}
	if !ready {
		return map[string]interface{}{"followed": false, "available": false}, nil
	}
	row, err := s.db.QueryOne(
		"SELECT id FROM follow_relation WHERE follower_id = ? AND followee_id = ?"+s.activeCond("follow_relation")+" LIMIT 1",
		userID, targetID)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"followed": row != nil, "available": true}, nil
}

// ListMine 我的关注 / 粉丝列表（附互关标记）
func (s *FollowService) ListMine(userID int64) (map[string]interface{}, error) {
	return s.ListForUser(&userID, userID)
}

// ListForUser 指定用户的关注 / 粉丝列表。
// viewerID 为空表示游客；viewer_followed 表示「当前查看者是否关注了列表中的这个人」。
// 自己看自己时：关注栏恒为 true，粉丝栏等于互关。
func (s *FollowService) ListForUser(viewerID *int64, targetID int64) (map[string]interface{}, error) {
	if targetID <= 0 {
		return nil, response.Invalid("用户 ID 不合法")
	}
	if !s.tableReady() {
		return map[string]interface{}{
			"available": false, "following": []interface{}{}, "followers": []interface{}{},
			"following_count": 0, "follower_count": 0, "mutual_count": 0,
		}, nil
	}
	exists, err := s.db.QueryOne("SELECT id FROM `user` WHERE id = ?", targetID)
	if err != nil {
		return nil, err
	}
	if exists == nil {
		return nil, response.NotFound("用户不存在")
	}
	condFr := s.activeCond("fr")
	condF2 := s.activeCond("f2")
	following, err := s.db.Query(
		`SELECT fr.followee_id AS user_id, u.nickname, u.avatar, u.avatar_object_key, u.fzu_verified,
                fr.created_at,
                EXISTS(SELECT 1 FROM follow_relation f2
                       WHERE f2.follower_id = fr.followee_id AND f2.followee_id = fr.follower_id`+condF2+`) AS mutual
         FROM follow_relation fr JOIN `+"`user`"+` u ON u.id = fr.followee_id
         WHERE fr.follower_id = ?`+condFr+`
         ORDER BY fr.created_at DESC LIMIT 200`, targetID)
	if err != nil {
		return nil, err
	}
	followers, err := s.db.Query(
		`SELECT fr.follower_id AS user_id, u.nickname, u.avatar, u.avatar_object_key, u.fzu_verified,
                fr.created_at,
                EXISTS(SELECT 1 FROM follow_relation f2
                       WHERE f2.follower_id = fr.followee_id AND f2.followee_id = fr.follower_id`+condF2+`) AS mutual
         FROM follow_relation fr JOIN `+"`user`"+` u ON u.id = fr.follower_id
         WHERE fr.followee_id = ?`+condFr+`
         ORDER BY fr.created_at DESC LIMIT 200`, targetID)
	if err != nil {
		return nil, err
	}

	// 查看者关注了谁：一次查完，两栏按钮状态都从这里取
	viewerFollows := map[int64]bool{}
	if viewerID != nil && *viewerID != targetID {
		rows, err := s.db.Query(
			"SELECT followee_id AS user_id FROM follow_relation WHERE follower_id = ?"+s.activeCond("follow_relation"),
			*viewerID)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			viewerFollows[asInt64(r["user_id"])] = true
		}
	}

	shape := func(r store.Row, selfFollowing bool) map[string]interface{} {
		uid := asInt64(r["user_id"])
		mutual := store.ToInt(r["mutual"]) == 1
		followedByViewer := false
		if viewerID != nil {
			if *viewerID == targetID {
				followedByViewer = selfFollowing || mutual
			} else {
				followedByViewer = viewerFollows[uid]
			}
		}
		return map[string]interface{}{
			"user_id": uid, "nickname": r["nickname"],
			"avatar": store.ToInt(r["avatar"]), "avatar_object_key": nullIfEmpty(r["avatar_object_key"]),
			"fzu_verified": store.ToInt(r["fzu_verified"]) == 1, "mutual": mutual,
			"viewer_followed": followedByViewer,
			"followed_at":     r["created_at"],
		}
	}
	followingList := make([]map[string]interface{}, 0, len(following))
	for _, r := range following {
		item := shape(r, true)
		item["followed"] = true
		followingList = append(followingList, item)
	}
	followerList := make([]map[string]interface{}, 0, len(followers))
	for _, r := range followers {
		followerList = append(followerList, shape(r, false))
	}
	mutual := 0
	for _, r := range followingList {
		if r["mutual"] == true {
			mutual++
		}
	}
	return map[string]interface{}{
		"available": true, "following": followingList, "followers": followerList,
		"following_count": len(followingList), "follower_count": len(followerList), "mutual_count": mutual,
	}, nil
}

// FolloweeIDs 我关注的全部用户 id
func (s *FollowService) FolloweeIDs(userID int64) ([]int64, error) {
	if userID <= 0 || !s.tableReady() {
		return []int64{}, nil
	}
	rows, err := s.db.Query(
		"SELECT fr.followee_id AS user_id FROM follow_relation fr WHERE fr.follower_id = ?"+s.activeCond("fr"), userID)
	if err != nil {
		return nil, err
	}
	out := make([]int64, 0, len(rows))
	for _, r := range rows {
		id := asInt64(r["user_id"])
		if id > 0 {
			out = append(out, id)
		}
	}
	return out, nil
}

// Counts 某用户关注/粉丝计数（他人主页）
func (s *FollowService) Counts(userID int64, viewerID *int64) (map[string]interface{}, error) {
	if !s.tableReady() {
		return map[string]interface{}{
			"available": false, "following_count": 0, "follower_count": 0, "followed": false,
		}, nil
	}
	cond := s.activeCond("fr")
	following, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM follow_relation fr WHERE fr.follower_id = ?"+cond, userID)
	if err != nil {
		return nil, err
	}
	followers, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM follow_relation fr WHERE fr.followee_id = ?"+cond, userID)
	if err != nil {
		return nil, err
	}
	followed := false
	if viewerID != nil && *viewerID != userID {
		row, err := s.db.QueryOne(
			"SELECT id FROM follow_relation fr WHERE fr.follower_id = ? AND fr.followee_id = ?"+cond+" LIMIT 1",
			*viewerID, userID)
		if err != nil {
			return nil, err
		}
		followed = row != nil
	}
	return map[string]interface{}{
		"available": true, "following_count": store.ToInt(following["c"]),
		"follower_count": store.ToInt(followers["c"]), "followed": followed,
	}, nil
}
