// Package service · 统一关键词搜索（与 Node 版 content.service.js 的 search_all 同口径）。
package service

import (
	"regexp"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
)

var (
	reNight     = regexp.MustCompile(`夜宵|宵夜`)
	reBreakfast = regexp.MustCompile(`早餐|早点`)
)

// SearchResult 搜索结果（点位 / 档口 / 菜品 / 用户 四组）
type SearchResult struct {
	Points   []map[string]interface{} `json:"points"`
	Stations []map[string]interface{} `json:"stations"`
	Dishes   []map[string]interface{} `json:"dishes"`
	Users    []map[string]interface{} `json:"users"`
}

// Search 统一关键词搜索：返回点位/档口/菜品三组匹配
func (s *ContentService) Search(q string) (*SearchResult, error) {
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, response.Invalid("请输入搜索关键词")
	}
	kw := "%" + q + "%"

	// 场景词扩展：数据里没有「夜宵/早餐」词条时，用营业时段兜底匹配
	sceneExpr := "0"
	if reNight.MatchString(q) {
		sceneExpr = "SUBSTRING_INDEX(IFNULL(c.business_hours,''), '-', -1) >= '21:00'"
	} else if reBreakfast.MatchString(q) {
		sceneExpr = "SUBSTRING_INDEX(IFNULL(c.business_hours,''), '-', 1) <= '07:30'"
	}

	points, err := s.db.Query(
		`SELECT c.id, c.name, c.type, c.location, c.avg_price, c.cover_object_key,
                (SELECT COUNT(*) FROM station s WHERE s.canteen_id = c.id AND s.status < 2) AS station_count,
                (SELECT SUM(sm.review_count) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                 WHERE sm.subject_type = 0 AND s.canteen_id = c.id) AS review_count,
                (SELECT ROUND(AVG(sm.rating_avg), 2) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                 WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS avg_score
         FROM canteen c
         WHERE c.enabled = 1 AND (c.name LIKE ? OR c.location LIKE ? OR c.tags LIKE ? OR c.business_hours LIKE ? OR (`+
			sceneExpr+`))
         ORDER BY c.type, c.id LIMIT 8`,
		kw, kw, kw, kw)
	if err != nil {
		return nil, err
	}

	stations, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM station s
         JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND (s.name LIKE ? OR s.category LIKE ?) ORDER BY s.id LIMIT 8`,
		kw, kw)
	if err != nil {
		return nil, err
	}

	dishes, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, s.id AS station_id,
                s.name AS station_name, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM dish d
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.status = 0 AND (d.name LIKE ? OR d.taste_tags LIKE ? OR d.taboo_tags LIKE ?
               OR s.name LIKE ? OR s.category LIKE ? OR c.name LIKE ?)
         ORDER BY d.id LIMIT 12`,
		kw, kw, kw, kw, kw, kw)
	if err != nil {
		return nil, err
	}

	// 用户：只按昵称匹配，封禁账号不出现；搜「菜品」时同名的同学排在菜品之后（前端综合排序）
	users, err := s.db.Query(
		"SELECT u.id, u.nickname, u.avatar, u.avatar_object_key, u.fzu_verified "+
			"FROM `user` u WHERE u.status < 2 AND u.nickname LIKE ? "+
			"ORDER BY u.fzu_verified DESC, u.id DESC LIMIT 8", kw)
	if err != nil {
		return nil, err
	}

	return &SearchResult{Points: points, Stations: stations, Dishes: dishes, Users: users}, nil
}

// HotKeywords 热搜词：高频菜品 + 高频品类 + 可命中的场景词
func (s *ContentService) HotKeywords() ([]string, error) {
	generic := map[string]bool{"综合": true, "其他": true, "": true}

	dishRows, err := s.db.Query(
		`SELECT d.name, IFNULL(sm.review_count, 0) AS cnt
         FROM dish d
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.status = 0
         ORDER BY cnt DESC, d.id ASC LIMIT 6`)
	if err != nil {
		return nil, err
	}

	catRows, err := s.db.Query(
		`SELECT s.category AS name, COUNT(*) AS cnt
         FROM station s
         JOIN dish d ON d.station_id = s.id AND d.status = 0
         WHERE s.status < 2 AND s.category <> ''
         GROUP BY s.category ORDER BY cnt DESC, s.category LIMIT 6`)
	if err != nil {
		return nil, err
	}

	sceneRow, err := s.db.QueryOne(
		`SELECT
            MAX(SUBSTRING_INDEX(IFNULL(business_hours,''), '-', -1) >= '21:00') AS has_night,
            MAX(SUBSTRING_INDEX(IFNULL(business_hours,''), '-', 1) <= '07:30') AS has_breakfast
         FROM canteen WHERE enabled = 1`)
	if err != nil {
		return nil, err
	}

	scene := []string{}
	if sceneRow != nil && asInt(sceneRow["has_night"]) == 1 {
		scene = append(scene, "夜宵")
	}
	if sceneRow != nil && asInt(sceneRow["has_breakfast"]) == 1 {
		scene = append(scene, "早餐")
	}

	out := []string{}
	seen := map[string]bool{}
	push := func(w string) {
		if w == "" || seen[w] || generic[w] || len([]rune(w)) > 10 || len(out) >= 8 {
			return
		}
		seen[w] = true
		out = append(out, w)
	}

	// 与 Node 一致：菜品词只取前 4 个，再拼品类词与场景词，最终去重截断到 8 个
	for i, r := range dishRows {
		if i >= 4 {
			break
		}
		push(asString(r["name"]))
	}
	for _, r := range catRows {
		push(asString(r["name"]))
	}
	for _, w := range scene {
		push(w)
	}
	return out, nil
}
