// Package service · 社区动态（对应 Node 版 post.service.js）。
// 发布真实落 post 表；有序媒体（图片/手账）+ 引用 + 话题 + 可见范围。
package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// PostService 动态服务
type PostService struct {
	db *store.DB
}

// NewPostService 构造
func NewPostService(db *store.DB) *PostService {
	return &PostService{db: db}
}

// mediaOf 有序媒体列表：media 优先；旧数据回退 images；历史手账引用并入媒体
func mediaOf(r store.Row) []interface{} {
	media := parseArr(vOf(r, "media"))
	base := make([]interface{}, 0)
	if len(media) > 0 {
		base = append(base, media...)
	} else {
		for _, k := range parseArr(vOf(r, "images")) {
			if truthyVal(k) {
				base = append(base, map[string]interface{}{"kind": "image", "key": k})
			}
		}
	}
	legacy := make([]interface{}, 0)
	for _, it := range parseArr(vOf(r, "links")) {
		l, ok := it.(map[string]interface{})
		if !ok || str(l["kind"]) != "journal" || l["journal"] == nil {
			continue
		}
		id := toNum(l["id"])
		name := str(l["name"])
		if name == "" {
			name = "美食手账"
		}
		legacy = append(legacy, map[string]interface{}{
			"kind": "journal", "id": int64(id), "name": name, "journal": l["journal"],
		})
	}
	if len(legacy) == 0 {
		return base
	}
	exists := map[string]bool{}
	for _, it := range base {
		if m, ok := it.(map[string]interface{}); ok && str(m["kind"]) == "journal" {
			exists[fmt.Sprintf("%v", m["id"])] = true
		}
	}
	out := make([]interface{}, 0, len(legacy)+len(base))
	for _, it := range legacy {
		m := it.(map[string]interface{})
		if !exists[fmt.Sprintf("%v", m["id"])] {
			out = append(out, it)
		}
	}
	return append(out, base...)
}

// vOf 行取值（缺失返回 nil）
func vOf(r store.Row, key string) interface{} { return r[key] }

// refsOf 引用块：统一带站内跳转路径；过滤无效 id 与手账
func refsOf(links interface{}) []map[string]interface{} {
	out := make([]map[string]interface{}, 0)
	for _, it := range parseArr(links) {
		l, ok := it.(map[string]interface{})
		if !ok {
			continue
		}
		rawKind := str(l["kind"])
		id := refID(l["id"])
		kind := rawKind
		url := ""
		switch rawKind {
		case "checkin":
			url = fmt.Sprintf("/checkin/%d", id)
		case "review":
			url = fmt.Sprintf("/post/%d", id)
		case "journal":
			url = ""
		case "dish", "菜品":
			kind, url = "dish", fmt.Sprintf("/dish/%d", id)
		case "station", "档口":
			kind, url = "station", fmt.Sprintf("/station/%d", id)
		case "canteen", "食堂", "点位":
			kind, url = "canteen", fmt.Sprintf("/canteen/%d", id)
		}
		if id <= 0 || kind == "journal" {
			continue
		}
		out = append(out, map[string]interface{}{"kind": kind, "id": id, "name": str(l["name"]), "url": url})
	}
	return out
}

func refID(raw interface{}) int64 {
	s := strings.ToLower(str(raw))
	for len(s) > 0 && s[0] >= 'a' && s[0] <= 'z' {
		s = s[1:]
	}
	var n int64
	_, _ = fmt.Sscanf(s, "%d", &n)
	return n
}

func toNum(v interface{}) float64 {
	if f, ok := toNumber(v); ok {
		return f
	}
	return 0
}

// postResp 行 → 响应对象
func postResp(r store.Row) map[string]interface{} {
	likes := store.ToInt(r["like_count"])
	comments := store.ToInt(r["comment_count"])
	visibility := store.ToInt(r["visibility"])
	if visibility == 0 {
		visibility = 1
	}
	return map[string]interface{}{
		"id":            store.ToInt(r["id"]),
		"kind":          "post",
		"content":       r["content"],
		"images":        parseArr(vOf(r, "images")),
		"media":         mediaOf(r),
		"topics":        parseArr(vOf(r, "topics")),
		"links":         parseArr(vOf(r, "links")),
		"refs":          refsOf(vOf(r, "links")),
		"visibility":    visibility,
		"like_count":    likes,
		"comment_count": comments,
		"liked":         store.ToInt(r["liked"]) == 1,
		"created_at":    r["created_at"],
		"author": map[string]interface{}{
			"id":                store.ToInt(r["user_id"]),
			"nickname":          r["nickname"],
			"avatar":            store.ToInt(r["avatar"]),
			"avatar_object_key": nullIfEmpty(r["avatar_object_key"]),
		},
	}
}

// ListPosts 动态列表（recommend / latest）
func (s *PostService) ListPosts(tab string, page, size int, userID *int64) (map[string]interface{}, error) {
	where := "p.status = 0 AND p.deleted_at IS NULL"
	likedExpr := "0"
	likeParams := []interface{}{}
	if userID != nil {
		likedExpr = "EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)"
		likeParams = append(likeParams, *userID)
	}
	totalRow, err := s.db.QueryOne("SELECT COUNT(*) n FROM post p WHERE " + where)
	if err != nil {
		return nil, err
	}
	order := "p.created_at DESC, p.id DESC"
	if tab == "recommend" {
		order = `(p.like_count * 3 + p.comment_count * 2
            + GREATEST(0, 24 - TIMESTAMPDIFF(HOUR, p.created_at, NOW())) / 12) DESC,
           p.created_at DESC, p.id DESC`
	}
	args := append(likeParams, size, (page-1)*size)
	rows, err := s.db.Query(
		`SELECT p.id, p.user_id, p.content, p.images, p.topics, p.like_count, p.comment_count,
                p.created_at, u.nickname, u.avatar, u.avatar_object_key,
                `+likedExpr+` AS liked
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE `+where+`
         ORDER BY `+order+`
         LIMIT ? OFFSET ?`, args...)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		list = append(list, postResp(r))
	}
	return map[string]interface{}{"list": list, "total": store.ToInt(totalRow["n"]), "page": page, "size": size}, nil
}

// ListUserPosts 某用户动态（他人只看公开）
func (s *PostService) ListUserPosts(userID int64, viewerID *int64, page, size int) (map[string]interface{}, error) {
	isSelf := viewerID != nil && *viewerID == userID
	visCond := ""
	if !isSelf {
		visCond = " AND p.visibility = 1"
	}
	likedSelect := "0"
	params := []interface{}{}
	if viewerID != nil {
		likedSelect = "EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)"
		params = append(params, *viewerID)
	}
	total, err := s.db.QueryOne(
		"SELECT COUNT(*) n FROM post p WHERE p.user_id = ? AND p.status = 0 AND p.deleted_at IS NULL"+visCond, userID)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT p.*, `+likedSelect+` AS liked, u.nickname, u.avatar, u.avatar_object_key
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE p.user_id = ? AND p.status = 0 AND p.deleted_at IS NULL`+visCond+`
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`, append(params, userID, size, (page-1)*size)...)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		list = append(list, postResp(r))
	}
	return map[string]interface{}{"list": list, "total": store.ToInt(total["n"]), "page": page, "size": size}, nil
}

// GetPost 动态详情（含可见范围鉴权）
func (s *PostService) GetPost(id int64, userID *int64) (map[string]interface{}, error) {
	likedSelect := "0"
	args := []interface{}{}
	if userID != nil {
		likedSelect = "EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)"
		args = append(args, *userID)
	}
	args = append(args, id)
	rows, err := s.db.Query(
		`SELECT p.*, u.nickname, u.avatar, u.avatar_object_key, `+likedSelect+` AS liked
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE p.id = ? AND p.status = 0 AND p.deleted_at IS NULL`, args...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, response.NotFound("动态不存在或已下架")
	}
	row := rows[0]
	vis := store.ToInt(row["visibility"])
	if vis == 0 {
		vis = 1
	}
	allowed := vis == 1
	if !allowed && userID != nil {
		allowed = store.ToInt(row["user_id"]) == int(*userID)
		if !allowed && vis == 2 && schema.HasTable(s.db, "follow_relation") {
			rel, err := s.db.QueryOne(
				`SELECT id FROM follow_relation
                 WHERE follower_id = ? AND followee_id = ? AND deleted_at IS NULL LIMIT 1`,
				*userID, row["user_id"])
			if err != nil {
				return nil, err
			}
			allowed = rel != nil
		}
	}
	if !allowed {
		return nil, response.NotFound("动态不存在或已下架")
	}
	return postResp(row), nil
}

// NormalizeTopics 话题规范化：#xxx# 形态、去重、≤12 字、最多 8 个
func NormalizeTopics(list interface{}) []string {
	arr, ok := list.([]interface{})
	if !ok {
		return []string{}
	}
	out := make([]string, 0, len(arr))
	for _, raw := range arr {
		name := strings.TrimSpace(strings.NewReplacer("#", "", "＃", "").Replace(str(raw)))
		name = truncateRunes(name, 12)
		if name == "" {
			continue
		}
		tag := "#" + name + "#"
		dup := false
		for _, t := range out {
			if t == tag {
				dup = true
				break
			}
		}
		if !dup {
			out = append(out, tag)
		}
		if len(out) >= 8 {
			break
		}
	}
	return out
}

// NormalizeMedia 有序媒体（图片 + 手账快照，最多 9 项）
func (s *PostService) NormalizeMedia(userID int64, raw interface{}) ([]map[string]interface{}, error) {
	arr, ok := raw.([]interface{})
	if !ok {
		return []map[string]interface{}{}, nil
	}
	if len(arr) > 9 {
		arr = arr[:9]
	}
	out := make([]map[string]interface{}, 0, len(arr))
	for _, it := range arr {
		m, ok := it.(map[string]interface{})
		if !ok {
			continue
		}
		kind := str(m["kind"])
		if kind == "" {
			kind = "image"
		}
		if kind == "image" {
			key := truncateRunes(str(m["key"]), 255)
			if key == "" || strings.HasPrefix(strings.ToLower(key), "http") {
				continue
			}
			out = append(out, map[string]interface{}{"kind": "image", "key": key})
			continue
		}
		if kind == "journal" {
			jid := int64(toNum(m["id"]))
			if jid <= 0 {
				continue
			}
			row, err := s.db.QueryOne(
				`SELECT id, title, DATE_FORMAT(date, '%Y-%m-%d') AS day, bg, bg_src, layout, cover
                 FROM journal WHERE id = ? AND user_id = ?`, jid, userID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				continue
			}
			name := asString(row["title"])
			if name == "" {
				name = "美食手账"
			}
			out = append(out, map[string]interface{}{
				"kind": "journal", "id": jid, "name": truncateRunes(name, 64),
				"journal": map[string]interface{}{
					"bg": row["bg"], "bg_src": nullIfEmpty(row["bg_src"]), "cover": nullIfEmpty(row["cover"]),
					"date": row["day"], "layout": layoutArr(row["layout"]),
				},
			})
		}
	}
	return out, nil
}

// NormalizeLinks 动态引用校验（名称由服务端回填）
func (s *PostService) NormalizeLinks(userID int64, raw interface{}) ([]map[string]interface{}, error) {
	arr, ok := raw.([]interface{})
	if !ok {
		return []map[string]interface{}{}, nil
	}
	if len(arr) > 5 {
		arr = arr[:5]
	}
	out := make([]map[string]interface{}, 0, len(arr))
	for _, it := range arr {
		l, ok := it.(map[string]interface{})
		if !ok {
			continue
		}
		kind := truncateRunes(str(l["kind"]), 8)
		idStr := truncateRunes(str(l["id"]), 16)
		numID := refID(idStr)
		switch kind {
		case "dish", "菜品":
			row, err := s.db.QueryOne("SELECT name FROM dish WHERE id = ? AND status = 0", numID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.NotFound("引用的菜品不存在或已下架")
			}
			out = append(out, map[string]interface{}{"kind": "dish", "id": fmt.Sprintf("%d", numID), "name": truncateRunes(asString(row["name"]), 64)})
		case "station", "档口":
			row, err := s.db.QueryOne("SELECT name FROM station WHERE id = ? AND status < 2", numID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.NotFound("引用的档口不存在或已下架")
			}
			out = append(out, map[string]interface{}{"kind": "station", "id": fmt.Sprintf("%d", numID), "name": truncateRunes(asString(row["name"]), 64)})
		case "canteen", "食堂", "点位":
			row, err := s.db.QueryOne("SELECT name FROM canteen WHERE id = ?", numID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.NotFound("引用的食堂不存在")
			}
			out = append(out, map[string]interface{}{"kind": "canteen", "id": fmt.Sprintf("%d", numID), "name": truncateRunes(asString(row["name"]), 64)})
		case "journal":
			row, err := s.db.QueryOne(
				`SELECT id, title, DATE_FORMAT(date, '%Y-%m-%d') AS day, bg, bg_src, layout, cover
                 FROM journal WHERE id = ? AND user_id = ?`, numID, userID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.NotFound("引用的手账不存在")
			}
			name := asString(row["title"])
			if name == "" {
				name = "美食手账"
			}
			style := "card"
			if str(l["style"]) == "image" {
				style = "image"
			}
			out = append(out, map[string]interface{}{
				"kind": "journal", "id": fmt.Sprintf("%d", numID), "name": truncateRunes(name, 64), "style": style,
				"journal": map[string]interface{}{
					"bg": row["bg"], "bg_src": nullIfEmpty(row["bg_src"]), "cover": nullIfEmpty(row["cover"]),
					"date": row["day"], "layout": layoutArr(row["layout"]),
				},
			})
		case "checkin":
			if !schema.HasTable(s.db, "check_in") {
				return nil, response.NotFound("打卡记录不存在")
			}
			row, err := s.db.QueryOne(
				`SELECT c.id, DATE_FORMAT(c.check_in_date, '%Y-%m-%d') AS day, ca.name AS canteen_name
                 FROM check_in c JOIN canteen ca ON ca.id = c.canteen_id
                 WHERE c.id = ? AND c.user_id = ?`, numID, userID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.Forbidden("只能引用自己的打卡记录")
			}
			out = append(out, map[string]interface{}{
				"kind": "checkin", "id": idStr,
				"name": truncateRunes(fmt.Sprintf("%s · %s 打卡", asString(row["canteen_name"]), asString(row["day"])), 64),
			})
		case "review":
			row, err := s.db.QueryOne(
				`SELECT r.id,
                        CASE r.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)
                                            WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)
                                            ELSE (SELECT name FROM canteen WHERE id = r.subject_id) END AS subject_name
                 FROM review r WHERE r.id = ? AND r.user_id = ? AND r.status = 0`, numID, userID)
			if err != nil {
				return nil, err
			}
			if row == nil {
				return nil, response.Forbidden("只能引用自己的已发布点评")
			}
			name := asString(row["subject_name"])
			if name == "" {
				name = "我的点评"
			}
			out = append(out, map[string]interface{}{"kind": "review", "id": idStr, "name": truncateRunes(name, 64)})
		default:
			out = append(out, map[string]interface{}{"kind": kind, "id": idStr, "name": truncateRunes(str(l["name"]), 64)})
		}
	}
	return out, nil
}

func layoutArr(v interface{}) []interface{} {
	arr := parseArr(v)
	if len(arr) > 60 {
		arr = arr[:60]
	}
	if arr == nil {
		return []interface{}{}
	}
	return arr
}

// CreatePost 发布动态
func (s *PostService) CreatePost(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	content := strings.TrimSpace(str(input["content"]))
	legacy := make([]string, 0)
	if arr, ok := input["images"].([]interface{}); ok {
		for _, it := range arr {
			if truthyVal(it) && len(legacy) < 9 {
				legacy = append(legacy, str(it))
			}
		}
	}
	var media []map[string]interface{}
	var err error
	if _, ok := input["media"].([]interface{}); ok {
		media, err = s.NormalizeMedia(userID, input["media"])
		if err != nil {
			return nil, err
		}
	} else {
		media = make([]map[string]interface{}, 0, len(legacy))
		for _, key := range legacy {
			media = append(media, map[string]interface{}{"kind": "image", "key": key})
		}
	}
	images := make([]string, 0, len(media))
	for _, m := range media {
		if str(m["kind"]) == "image" {
			images = append(images, str(m["key"]))
		}
	}
	topics := NormalizeTopics(input["topics"])
	links, err := s.NormalizeLinks(userID, input["links"])
	if err != nil {
		return nil, err
	}
	if content == "" && len(media) == 0 {
		return nil, response.Invalid("动态内容和图片至少填一项")
	}
	if len([]rune(content)) > 1000 {
		return nil, response.Invalid("正文最多 1000 字")
	}
	visibility := 1
	if f, ok := toNumber(input["visibility"]); ok && (f == 1 || f == 2 || f == 3) {
		visibility = int(f)
	}
	imagesJSON, _ := json.Marshal(images)
	mediaJSON, _ := json.Marshal(media)
	topicsJSON, _ := json.Marshal(topics)
	linksJSON, _ := json.Marshal(links)
	res, err := s.db.Exec(
		"INSERT INTO post (user_id, content, images, media, topics, links, visibility) VALUES (?, ?, ?, ?, ?, ?, ?)",
		userID, content, string(imagesJSON), string(mediaJSON), string(topicsJSON), string(linksJSON), visibility)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return s.GetPost(id, &userID)
}

// UpdatePost 编辑动态（仅作者）
func (s *PostService) UpdatePost(userID, postID int64, input map[string]interface{}) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT id, user_id FROM post WHERE id = ? AND deleted_at IS NULL", postID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("动态不存在或已删除")
	}
	if store.ToInt(row["user_id"]) != int(userID) {
		return nil, response.Forbidden("只能修改自己的动态")
	}
	content := strings.TrimSpace(str(input["content"]))
	legacy := make([]string, 0)
	if arr, ok := input["images"].([]interface{}); ok {
		for _, it := range arr {
			if truthyVal(it) && len(legacy) < 9 {
				legacy = append(legacy, str(it))
			}
		}
	}
	var media []map[string]interface{}
	if _, ok := input["media"].([]interface{}); ok {
		media, err = s.NormalizeMedia(userID, input["media"])
		if err != nil {
			return nil, err
		}
	} else {
		media = make([]map[string]interface{}, 0, len(legacy))
		for _, key := range legacy {
			media = append(media, map[string]interface{}{"kind": "image", "key": key})
		}
	}
	images := make([]string, 0, len(media))
	for _, m := range media {
		if str(m["kind"]) == "image" {
			images = append(images, str(m["key"]))
		}
	}
	topics := NormalizeTopics(input["topics"])
	links, err := s.NormalizeLinks(userID, input["links"])
	if err != nil {
		return nil, err
	}
	if content == "" && len(media) == 0 {
		return nil, response.Invalid("动态内容和图片至少填一项")
	}
	if len([]rune(content)) > 1000 {
		return nil, response.Invalid("正文最多 1000 字")
	}
	visibility := 1
	if f, ok := toNumber(input["visibility"]); ok && (f == 1 || f == 2 || f == 3) {
		visibility = int(f)
	}
	imagesJSON, _ := json.Marshal(images)
	mediaJSON, _ := json.Marshal(media)
	topicsJSON, _ := json.Marshal(topics)
	linksJSON, _ := json.Marshal(links)
	if _, err := s.db.Exec(
		`UPDATE post SET content = ?, images = ?, media = ?, topics = ?, links = ?, visibility = ?
         WHERE id = ?`, content, string(imagesJSON), string(mediaJSON), string(topicsJSON), string(linksJSON), visibility, postID); err != nil {
		return nil, err
	}
	return s.GetPost(postID, &userID)
}

// ToggleLike 点赞 / 取消点赞（幂等）
// 并发安全：同一动态的点赞串行化（行锁），like_count 以 post_like 真实计数回写，
// 避免并发双击时 INSERT 撞唯一键返回 409 或计数失真。
func (s *PostService) ToggleLike(userID, postID int64) (map[string]interface{}, error) {
	tx, err := s.db.BeginTx(context.Background())
	if err != nil {
		return nil, err
	}
	var authorID int64
	if err := tx.QueryRowContext(context.Background(),
		"SELECT user_id FROM post WHERE id = ? AND status = 0 AND deleted_at IS NULL FOR UPDATE", postID).Scan(&authorID); err != nil {
		_ = tx.Rollback()
		return nil, response.NotFound("动态不存在")
	}
	var dummy int
	existing := tx.QueryRowContext(context.Background(),
		"SELECT 1 FROM post_like WHERE user_id = ? AND post_id = ? FOR UPDATE", userID, postID).Scan(&dummy) == nil
	liked := false
	if existing {
		if _, err := tx.ExecContext(context.Background(),
			"DELETE FROM post_like WHERE user_id = ? AND post_id = ?", userID, postID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	} else {
		if _, err := tx.ExecContext(context.Background(),
			"INSERT INTO post_like (user_id, post_id) VALUES (?, ?)", userID, postID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		liked = true
	}
	var likeCount int
	if err := tx.QueryRowContext(context.Background(),
		"SELECT COUNT(*) FROM post_like WHERE post_id = ?", postID).Scan(&likeCount); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(context.Background(),
		"UPDATE post SET like_count = ? WHERE id = ?", likeCount, postID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if liked && authorID != userID {
		name := "有同学"
		if liker, _ := s.db.QueryOne("SELECT nickname FROM `user` WHERE id = ?", userID); liker != nil {
			name = asString(liker["nickname"])
		}
		_ = CreateNotification(s.db, authorID, "like", "收到新的点赞",
			name+" 赞了你的动态", "post", postID)
	}
	return map[string]interface{}{"liked": liked, "like_count": likeCount}, nil
}

// DeletePost 删除自己的动态（软删）
func (s *PostService) DeletePost(userID, postID int64) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT user_id FROM post WHERE id = ? AND deleted_at IS NULL", postID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("动态不存在")
	}
	if store.ToInt(row["user_id"]) != int(userID) {
		return nil, response.Forbidden("只能删除自己的动态")
	}
	if _, err := s.db.Exec("UPDATE post SET deleted_at = NOW() WHERE id = ?", postID); err != nil {
		return nil, err
	}
	return map[string]interface{}{"deleted": true, "id": postID}, nil
}

// truthyVal JS 风格真值判断
func truthyVal(v interface{}) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0
	case int:
		return x != 0
	case int64:
		return x != 0
	}
	return true
}
