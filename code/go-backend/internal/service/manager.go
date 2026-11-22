// Package service · 窗口负责人（对应 Node 版 manager.service.js）：
// 本窗口概览 / 动态公告 / 公开回应评价。
package service

import (
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

var stationPostTypes = []string{"new_dish", "menu_change", "away", "promo"}

// AssertManager 校验当前用户是该窗口负责人
func AssertManager(db *store.DB, userID, stationID int64) error {
	s, err := db.QueryOne("SELECT manager_user_id FROM station WHERE id = ?", stationID)
	if err != nil {
		return err
	}
	if s == nil || asInt64(s["manager_user_id"]) != userID {
		return response.Forbidden("你不是该窗口的负责人")
	}
	return nil
}

// StationSummary 本窗口概览：评分 / 评价 / 近期点评 / 公告
func StationSummary(db *store.DB, stationID int64) (map[string]interface{}, error) {
	station, err := db.QueryOne(
		`SELECT s.id, s.name, s.category, s.status, c.name AS canteen_name
         FROM station s JOIN canteen c ON c.id = s.canteen_id WHERE s.id = ?`, stationID)
	if err != nil {
		return nil, err
	}
	if station == nil {
		return nil, response.NotFound("窗口不存在")
	}
	summary, err := db.QueryOne(
		"SELECT review_count, rating_avg FROM review_summary WHERE subject_type = 1 AND subject_id = ?", stationID)
	if err != nil {
		return nil, err
	}
	var summaryOut interface{}
	if summary != nil {
		summaryOut = summary
	}
	recent, err := db.Query(
		`SELECT r.overall_score, r.content, r.created_at, u.nickname
         FROM review r JOIN `+"`user`"+` u ON u.id = r.user_id
         WHERE r.subject_type = 1 AND r.subject_id = ? AND r.status = 0
         ORDER BY r.created_at DESC LIMIT 10`, stationID)
	if err != nil {
		return nil, err
	}
	posts, err := db.Query(
		"SELECT id, type, content, starts_at, ends_at, created_at FROM station_post WHERE station_id = ? ORDER BY created_at DESC LIMIT 20", stationID)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"station": station, "summary": summaryOut, "recentReviews": recent, "posts": posts,
	}, nil
}

// CreateStationPost 发布动态公告（type 白名单，天数缺省 3）
func CreateStationPost(db *store.DB, userID, stationID int64, input map[string]interface{}) error {
	if err := AssertManager(db, userID, stationID); err != nil {
		return err
	}
	typ := asString(input["type"])
	ok := false
	for _, t := range stationPostTypes {
		if t == typ {
			ok = true
			break
		}
	}
	if !ok {
		return response.Invalid("公告类型不合法")
	}
	days := 3
	if n, ok := toNumber(input["days"]); ok {
		if v := int(n); v > 0 {
			days = v
		}
	}
	content := truncateRunes(strings.TrimSpace(asString(input["content"])), 200)
	_, err := db.Exec(
		"INSERT INTO station_post (station_id, author_id, type, content, starts_at, ends_at) VALUES (?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? DAY))",
		stationID, userID, typ, content, days)
	return err
}

// ReplyReview 负责人公开回应评价（每评仅一条，回评人收到通知）
func ReplyReview(db *store.DB, userID, reviewID int64, content string) error {
	review, err := db.QueryOne("SELECT * FROM review WHERE id = ?", reviewID)
	if err != nil {
		return err
	}
	if review == nil {
		return response.NotFound("评价不存在")
	}
	var stationID int64
	switch store.ToInt(review["subject_type"]) {
	case 1:
		stationID = asInt64(review["subject_id"])
	case 0:
		d, err := db.QueryOne("SELECT station_id FROM dish WHERE id = ?", review["subject_id"])
		if err != nil {
			return err
		}
		if d != nil {
			stationID = asInt64(d["station_id"])
		}
	}
	if stationID == 0 {
		return response.Invalid("该评价不支持窗口回应")
	}
	if err := AssertManager(db, userID, stationID); err != nil {
		return err
	}
	dup, err := db.QueryOne("SELECT id FROM review_reply WHERE review_id = ?", reviewID)
	if err != nil {
		return err
	}
	if dup != nil {
		return response.Conflict("该评价已有公开回应", nil)
	}
	body := truncateRunes(strings.TrimSpace(content), 500)
	if _, err := db.Exec(
		"INSERT INTO review_reply (review_id, user_id, content) VALUES (?, ?, ?)",
		reviewID, userID, body); err != nil {
		return err
	}
	return CreateNotification(db, asInt64(review["user_id"]), "reply", "窗口负责人回应了你的点评",
		truncateRunes(body, 200), "review", reviewID)
}
