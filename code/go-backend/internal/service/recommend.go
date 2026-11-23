// Package service · 推荐、口碑榜、档口列表。
package service

import (
	"fmt"
	"strings"
)

// RecommendItem 推荐卡片（字段名与 Node 版一致）
type RecommendItem struct {
	SubjectType int         `json:"subjectType"`
	SubjectID   interface{} `json:"subjectId"`
	Name        string      `json:"name"`
	Subtitle    string      `json:"subtitle"`
	Cover       interface{} `json:"cover"`
	AvgScore    float64     `json:"avgScore"`
	ReviewCount int         `json:"reviewCount"`
	ReasonCode  string      `json:"reasonCode"`
	Reason      string      `json:"reason"`
}

func mapRecommendRow(r map[string]interface{}, reasonCode, reason string) RecommendItem {
	return RecommendItem{
		SubjectType: 1,
		SubjectID:   r["id"],
		Name:        asString(r["name"]),
		Subtitle:    asString(r["canteen_name"]) + " · " + asString(r["category"]),
		Cover:       r["cover_object_key"],
		AvgScore:    asFloat(r["rating_avg"]),
		ReviewCount: asInt(r["review_count"]),
		ReasonCode:  reasonCode,
		Reason:      reason,
	}
}

// Recommendations 首页推荐两块：top（高分口碑）+ forYou（为你推荐）
// userId 为 0 表示未登录
func (s *ContentService) Recommendations(userID int64) (map[string]interface{}, error) {
	topRows, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM station s
         JOIN canteen c ON c.id = s.canteen_id
         JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND sm.review_count >= ?
         ORDER BY sm.rating_avg DESC LIMIT 8`, s.minSamples)
	if err != nil {
		return nil, err
	}
	top := make([]RecommendItem, 0, len(topRows))
	for _, r := range topRows {
		top = append(top, mapRecommendRow(r, "top_score",
			fmt.Sprintf("%d 条真实评价，均分 %v", asInt(r["review_count"]), asFloat(r["rating_avg"]))))
	}

	var forYou []RecommendItem
	prefCategories := []string{}
	if userID > 0 {
		favRows, err := s.db.Query(
			`SELECT DISTINCT CASE f.subject_type
                WHEN 1 THEN (SELECT category FROM station WHERE id = f.subject_id)
                WHEN 0 THEN (SELECT s2.category FROM dish d JOIN station s2 ON s2.id = d.station_id WHERE d.id = f.subject_id)
                ELSE NULL END AS category
             FROM favorite f WHERE f.user_id = ?`, userID)
		if err != nil {
			return nil, err
		}
		for _, r := range favRows {
			if c := asString(r["category"]); c != "" {
				prefCategories = append(prefCategories, c)
			}
		}
	}

	if len(prefCategories) > 0 {
		ph := make([]string, len(prefCategories))
		args := make([]interface{}, len(prefCategories))
		for i, c := range prefCategories {
			ph[i] = "?"
			args[i] = c
		}
		matched, err := s.db.Query(
			`SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND s.category IN (`+strings.Join(ph, ",")+`) AND sm.review_count > 0
             ORDER BY sm.rating_avg DESC LIMIT 8`, args...)
		if err != nil {
			return nil, err
		}
		if len(matched) >= 3 {
			forYou = make([]RecommendItem, 0, len(matched))
			for _, r := range matched {
				forYou = append(forYou, mapRecommendRow(r, "pref_category",
					"你收藏过「"+asString(r["category"])+"」类"))
			}
		}
	}

	if forYou == nil {
		hotRows, err := s.db.Query(
			`SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND sm.review_count > 0
             ORDER BY sm.review_count DESC LIMIT 8`)
		if err != nil {
			return nil, err
		}
		forYou = make([]RecommendItem, 0, len(hotRows))
		for i, r := range hotRows {
			forYou = append(forYou, mapRecommendRow(r, "hot_fallback",
				fmt.Sprintf("近期人气第 %d", i+1)))
		}
	}

	return map[string]interface{}{"top": top, "forYou": forYou}, nil
}

// 榜单周期 → 回看天数（-1 表示全部历史）
var rankPeriodDays = map[string]int{"day": 1, "week": 7, "month": 30, "all": -1}

// 榜单维度 → 排序表达式
var rankSortExpr = map[string]string{
	"hot":   "review_count DESC, rating_avg DESC",
	"score": "rating_avg DESC, review_count DESC",
	"like":  "like_count DESC, review_count DESC",
}

// Rankings 校园口碑榜（按档口，真实评价聚合）
func (s *ContentService) Rankings(period, dim string, limit int) ([]map[string]interface{}, error) {
	days, ok := rankPeriodDays[period]
	if !ok {
		days = 7
	}
	orderBy, ok := rankSortExpr[dim]
	if !ok {
		orderBy = rankSortExpr["hot"]
	}
	if limit <= 0 {
		limit = 10
	}

	where := []string{"r.subject_type = 1", "r.status = 0", "s.status < 2", "c.enabled = 1"}
	params := []interface{}{}
	if days >= 0 {
		where = append(where, "r.created_at >= NOW() - INTERVAL ? DAY")
		params = append(params, days)
	}

	rows, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.cover_object_key,
                c.id AS canteen_id, c.name AS canteen_name, c.avg_price,
                COUNT(r.id) AS review_count,
                ROUND(AVG(r.overall_score), 2) AS rating_avg,
                SUM(r.like_count) AS like_count
         FROM review r
         JOIN station s ON s.id = r.subject_id
         JOIN canteen c ON c.id = s.canteen_id
         WHERE `+strings.Join(where, " AND ")+`
         GROUP BY s.id, s.name, s.category, s.cover_object_key, c.id, c.name, c.avg_price
         ORDER BY `+orderBy+`, s.id ASC
         LIMIT ?`, append(params, limit)...)
	if err != nil {
		return nil, err
	}

	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		var avgPrice interface{}
		if r["avg_price"] != nil {
			avgPrice = asFloat(r["avg_price"])
		}
		out = append(out, map[string]interface{}{
			"id":             r["id"],
			"name":           asString(r["name"]),
			"category":       r["category"],
			"coverObjectKey": r["cover_object_key"],
			"canteenId":      r["canteen_id"],
			"canteenName":    asString(r["canteen_name"]),
			"avgPrice":       avgPrice,
			"reviewCount":    asInt(r["review_count"]),
			"ratingAvg":      asFloat(r["rating_avg"]),
			"likeCount":      asInt(r["like_count"]),
		})
	}
	return out, nil
}

// Stations 档口轻量列表（对比选择器池）
func (s *ContentService) Stations() ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.status, s.canteen_id,
                c.name AS canteen_name,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND c.enabled = 1
         ORDER BY s.id`)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]interface{}{
			"id":          r["id"],
			"name":        asString(r["name"]),
			"category":    r["category"],
			"status":      asInt(r["status"]),
			"canteenId":   r["canteen_id"],
			"canteenName": asString(r["canteen_name"]),
			"ratingAvg":   asFloat(r["rating_avg"]),
			"reviewCount": asInt(r["review_count"]),
		})
	}
	return out, nil
}
