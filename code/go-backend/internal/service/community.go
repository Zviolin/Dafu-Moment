// Package service · 社区聚合流（对应 Node 版 community.service.js）。
// 社区 = 动态（post）流；sort 热门/最新/关注 + mine 只看本人。
package service

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	candidateMax = 300
	freshWindow  = 7 * 24 * time.Hour
)

// CommunityService 社区流
type CommunityService struct {
	db     *store.DB
	follow *FollowService
}

// NewCommunityService 构造
func NewCommunityService(db *store.DB, follow *FollowService) *CommunityService {
	return &CommunityService{db: db, follow: follow}
}

// FeedOptions 社区流筛选
type FeedOptions struct {
	ViewerID *int64
	Sort     string
	Mine     bool
	Page     int
	Size     int
}

// imageURL 图片对象键归一（站内路径/完整链接原样保留，其余补 /img/）
func imageURL(k interface{}) string {
	s := str(k)
	if strings.HasPrefix(s, "http") || strings.HasPrefix(s, "blob:") || strings.HasPrefix(s, "/") {
		return s
	}
	return "/img/" + s
}

// commentCountExpr 顶层评论计数表达式（单层口径）
func (s *CommunityService) commentCountExpr(alias string) string {
	table := ""
	if schema.HasTable(s.db, "post_comment") {
		table = "post_comment"
	} else if schema.HasTable(s.db, "review_reply") {
		table = "review_reply"
	}
	if table == "" {
		return alias + ".comment_count"
	}
	conds := []string{"c.parent_type = 1", "c.parent_id = " + alias + ".id"}
	if schema.HasColumn(s.db, table, "deleted_at") {
		conds = append(conds, "c.deleted_at IS NULL")
	}
	if schema.HasColumn(s.db, table, "status") {
		conds = append(conds, "c.status = 0")
	}
	return "(SELECT COUNT(*) FROM `" + table + "` c WHERE " + strings.Join(conds, " AND ") + ")"
}

// hotScore 热门分：互动量 + 7 天新鲜度
func hotScore(likes, comments int, createdAt interface{}) float64 {
	at := parseTime(createdAt)
	fresh := 0.0
	if !at.IsZero() {
		age := time.Since(at)
		if age < 0 {
			age = 0
		}
		fresh = 1 - float64(age)/float64(freshWindow)
		if fresh < 0 {
			fresh = 0
		}
	}
	return float64(likes)*3 + float64(comments)*2 + fresh*3
}

func parseTime(v interface{}) time.Time {
	s := str(v)
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.000Z", "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t
		}
	}
	return time.Time{}
}

// postCard 动态卡片
func (s *CommunityService) postCard(p store.Row, liked map[int64]bool) map[string]interface{} {
	likes := store.ToInt(p["like_count"])
	comments := store.ToInt(p["comment_count"])
	images := make([]string, 0)
	for _, k := range parseArr(p["images"]) {
		if truthyVal(k) {
			images = append(images, imageURL(k))
		}
	}
	if len(images) > 9 {
		images = images[:9]
	}
	topics := make([]string, 0)
	for _, t := range parseArr(p["topics"]) {
		topics = append(topics, str(t))
	}
	id := asInt64(p["id"])
	return map[string]interface{}{
		"id":     fmt.Sprintf("p-%d", id),
		"kind":   "post",
		"biz_id": id,
		"author": map[string]interface{}{
			"id":                asInt64(p["user_id"]),
			"nickname":          p["nickname"],
			"avatar_object_key": nullIfEmpty(p["avatar_object_key"]),
		},
		"created_at":    p["created_at"],
		"content":       orString(p["content"]),
		"images":        images,
		"media":         mediaOf(p),
		"topics":        topics,
		"refs":          refsOf(p["links"]),
		"like_count":    likes,
		"comment_count": comments,
		"liked":         liked[id],
		"hot":           hotScore(likes, comments, p["created_at"]),
	}
}

func orString(v interface{}) interface{} {
	if v == nil {
		return ""
	}
	return v
}

// Feed 社区动态流
func (s *CommunityService) Feed(opt FeedOptions) (map[string]interface{}, error) {
	sortKey := opt.Sort
	if sortKey != "hot" && sortKey != "latest" && sortKey != "following" {
		sortKey = "latest"
	}
	page := opt.Page
	if page < 1 {
		page = 1
	}
	size := opt.Size
	if size <= 0 {
		size = 12
	}
	if size > 30 {
		size = 30
	}
	offset := (page - 1) * size
	need := page * size
	if need > candidateMax {
		need = candidateMax
	}
	empty := map[string]interface{}{"list": []interface{}{}, "total": 0, "page": page, "size": size}

	var authorIDs []int64
	if sortKey == "following" {
		if opt.ViewerID == nil {
			return empty, nil
		}
		ids, err := s.follow.FolloweeIDs(*opt.ViewerID)
		if err != nil {
			return nil, err
		}
		if len(ids) == 0 {
			return empty, nil
		}
		authorIDs = ids
	}
	var mineID *int64
	if opt.Mine {
		if opt.ViewerID == nil {
			return empty, nil
		}
		mineID = opt.ViewerID
	}

	where := []string{"p.status = 0", "p.deleted_at IS NULL"}
	params := []interface{}{}
	if mineID != nil {
		where = append(where, "p.user_id = ?")
		params = append(params, *mineID)
	} else if len(authorIDs) > 0 {
		ph := make([]string, len(authorIDs))
		for i, id := range authorIDs {
			ph[i] = "?"
			params = append(params, id)
		}
		where = append(where, "p.user_id IN ("+strings.Join(ph, ",")+")")
	}
	if opt.ViewerID != nil {
		where = append(where, `(p.visibility = 1 OR p.user_id = ? OR (p.visibility = 2 AND EXISTS(
            SELECT 1 FROM follow_relation fr
             WHERE fr.follower_id = ? AND fr.followee_id = p.user_id AND fr.deleted_at IS NULL)))`)
		params = append(params, *opt.ViewerID, *opt.ViewerID)
	} else {
		where = append(where, "p.visibility = 1")
	}
	whereSQL := strings.Join(where, " AND ")

	totalRow, err := s.db.QueryOne("SELECT COUNT(*) n FROM post p WHERE "+whereSQL, params...)
	if err != nil {
		return nil, err
	}
	cc := s.commentCountExpr("p")
	rows, err := s.db.Query(
		`SELECT p.id, p.user_id, p.content, p.images, p.media, p.topics, p.links,
                p.like_count, `+cc+` AS comment_count, p.created_at,
                u.nickname, u.avatar, u.avatar_object_key
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE `+whereSQL+`
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ?`, append(params, need)...)
	if err != nil {
		return nil, err
	}

	ids := make([]int64, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, asInt64(r["id"]))
	}
	liked, err := s.likedSet(ids, opt.ViewerID)
	if err != nil {
		return nil, err
	}
	cards := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		cards = append(cards, s.postCard(r, liked))
	}
	if sortKey == "hot" {
		sort.SliceStable(cards, func(i, j int) bool {
			a, b := cards[i]["hot"].(float64), cards[j]["hot"].(float64)
			if a != b {
				return a > b
			}
			return parseTime(cards[i]["created_at"]).After(parseTime(cards[j]["created_at"]))
		})
	}
	if offset > len(cards) {
		cards = []map[string]interface{}{}
	} else {
		end := offset + size
		if end > len(cards) {
			end = len(cards)
		}
		cards = cards[offset:end]
	}
	for _, c := range cards {
		delete(c, "hot")
	}
	return map[string]interface{}{"list": cards, "total": store.ToInt(totalRow["n"]), "page": page, "size": size}, nil
}

// likedSet 批量取当前用户已点赞的动态 id
func (s *CommunityService) likedSet(ids []int64, viewerID *int64) (map[int64]bool, error) {
	out := map[int64]bool{}
	if viewerID == nil || len(ids) == 0 {
		return out, nil
	}
	ph := make([]string, len(ids))
	args := make([]interface{}, 0, len(ids)+1)
	args = append(args, *viewerID)
	for i, id := range ids {
		ph[i] = "?"
		args = append(args, id)
	}
	rows, err := s.db.Query(
		"SELECT post_id AS id FROM post_like WHERE user_id = ? AND post_id IN ("+strings.Join(ph, ",")+")", args...)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		out[asInt64(r["id"])] = true
	}
	return out, nil
}
