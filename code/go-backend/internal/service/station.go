// Package service · 档口详情 / 档口对比 / 筛选关键词配置。
package service

import (
	"fmt"
	"math"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// StationDetail 档口详情（含菜品、公告与推荐菜）
func (s *ContentService) StationDetail(id int64) (map[string]interface{}, error) {
	station, err := s.db.QueryOne(
		`SELECT s.id, s.canteen_id, s.name, s.category, s.status, s.cover_object_key,
                c.name AS canteen_name, c.type AS canteen_type
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         WHERE s.id = ? AND s.status < 2`, id)
	if err != nil {
		return nil, err
	}
	if station == nil {
		return nil, response.NotFound("窗口不存在或已下架")
	}
	summaryRow, err := s.db.QueryOne(
		"SELECT review_count, rating_avg, dim_sums, hist_1, hist_2, hist_3, hist_4, hist_5 FROM review_summary WHERE subject_type = 1 AND subject_id = ?", id)
	if err != nil {
		return nil, err
	}
	var summary interface{}
	if summaryRow != nil {
		summary = parseSummary(summaryRow)
	}
	dishes, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.taste_tags, d.taboo_tags, d.cover_object_key,
                d.is_recommended AS isRecommended, sm.rating_avg, sm.review_count
         FROM dish d LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.station_id = ? AND d.status = 0 ORDER BY d.id`, id)
	if err != nil {
		return nil, err
	}
	recommendedRows, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.cover_object_key, d.is_recommended AS isRecommended,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         FROM dish d LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.station_id = ? AND d.status = 0
         ORDER BY d.is_recommended DESC, sm.rating_avg DESC, sm.review_count DESC, d.id ASC
         LIMIT 3`, id)
	if err != nil {
		return nil, err
	}
	recommended := make([]map[string]interface{}, 0, len(recommendedRows))
	for _, d := range recommendedRows {
		unit := asString(d["price_unit"])
		if unit == "" {
			unit = "元"
		}
		recommended = append(recommended, map[string]interface{}{
			"id": d["id"], "name": d["name"], "price": asFloat(d["price"]), "priceUnit": unit,
			"isEstimated": store.ToInt(d["is_estimated"]) == 1, "coverObjectKey": d["cover_object_key"],
			"isRecommended": store.ToInt(d["isRecommended"]) == 1,
			"ratingAvg":     asFloat(d["rating_avg"]), "reviewCount": store.ToInt(d["review_count"]),
		})
	}
	posts, err := s.db.Query(
		`SELECT id, type, content, created_at FROM station_post
         WHERE station_id = ? AND (ends_at IS NULL OR ends_at > NOW())
         ORDER BY created_at DESC LIMIT 10`, id)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"station": station, "summary": summary, "dishes": dishes, "posts": posts, "recommended": recommended,
	}, nil
}

// CompareStations 档口对比（2~4 个，任一缺失即 404）
func (s *ContentService) CompareStations(ids []int64) ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.status, s.cover_object_key, s.canteen_id,
                c.name AS canteen_name, c.type AS canteen_type,
                sm.rating_avg, sm.review_count, sm.dim_sums
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.id IN (`+placeholders(len(ids))+`) AND s.status < 2`, int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	byID := map[int64]store.Row{}
	for _, r := range rows {
		byID[asInt64(r["id"])] = r
	}
	for _, id := range ids {
		if byID[id] == nil {
			return nil, response.NotFound(fmt.Sprintf("档口 %d 不存在或已下架", id))
		}
	}
	out := make([]map[string]interface{}, 0, len(ids))
	for _, id := range ids {
		r := byID[id]
		reviewCount := store.ToInt(r["review_count"])
		dimSums := parseJSONObject(r["dim_sums"])
		dimScores := map[string]float64{}
		if reviewCount > 0 {
			for k, v := range dimSums {
				dimScores[k] = math.Round(asFloat(v)/float64(reviewCount)*100) / 100
			}
		}
		out = append(out, map[string]interface{}{
			"id": r["id"], "name": r["name"], "category": r["category"], "status": store.ToInt(r["status"]),
			"coverObjectKey": nullIfEmpty(r["cover_object_key"]),
			"canteenId":      r["canteen_id"], "canteenName": r["canteen_name"],
			"canteenType": store.ToInt(r["canteen_type"]), "ratingAvg": asFloat(r["rating_avg"]),
			"reviewCount": reviewCount, "dimScores": dimScores,
		})
	}
	return out, nil
}

/* ---------------- 筛选关键词配置 ---------------- */

var systemGroups = []string{"canteen_type", "price", "rating", "sort", "priority"}

type filterGroup struct {
	GroupKey string
	Label    string
	Sort     int
	Enabled  bool
}

var defaultFilterGroups = []filterGroup{
	{"canteen_type", "点位类型", 10, true},
	{"price", "人均价格", 20, true},
	{"rating", "评分", 30, true},
	{"taste", "口味", 40, true},
	{"taboo", "忌口", 50, true},
	{"sort", "排序", 60, true},
	{"priority", "优先", 70, true},
}

var defaultKeywords = map[string][]string{
	"taste": {"偏辣", "清淡", "咸鲜", "香脆", "甜香"},
	"taboo": {"清真", "素食", "无香菜", "无葱蒜"},
}

type presetItem struct {
	Kind    string
	Label   string
	Lo      *float64
	Hi      *float64
	Enabled bool
	Sort    int
}

var defaultPricePresets = []presetItem{
	{"price", "10元内", fptr(0), fptr(10), true, 10},
	{"price", "10-20元", fptr(10), fptr(20), true, 20},
	{"price", "20-30元", fptr(20), fptr(30), true, 30},
	{"price", "30-50元", fptr(30), fptr(50), true, 40},
	{"price", "50元以上", fptr(50), nil, true, 50},
}

var defaultRatingPresets = []presetItem{
	{"rating", "4.5分以上", fptr(4.5), nil, true, 10},
	{"rating", "4.0分以上", fptr(4.0), nil, true, 20},
	{"rating", "3.5分以上", fptr(3.5), nil, true, 30},
}

func fptr(v float64) *float64 { return &v }

// allFilterGroups 全部分组（含停用），按排序号
func (s *ContentService) allFilterGroups() []filterGroup {
	rows, err := s.db.Query("SELECT id, group_key, label, sort, enabled FROM filter_group ORDER BY sort, id")
	if err == nil && len(rows) > 0 {
		out := make([]filterGroup, 0, len(rows))
		for _, r := range rows {
			out = append(out, filterGroup{
				GroupKey: asString(r["group_key"]), Label: asString(r["label"]),
				Sort: store.ToInt(r["sort"]), Enabled: store.ToInt(r["enabled"]) == 1,
			})
		}
		return out
	}
	return defaultFilterGroups
}

// allPresets 全部常驻档位（含停用）
func (s *ContentService) allPresets() []presetItem {
	rows, err := s.db.Query("SELECT id, kind, label, lo, hi, sort, enabled FROM filter_preset ORDER BY kind, sort, id")
	if err == nil && len(rows) > 0 {
		out := make([]presetItem, 0, len(rows))
		for _, r := range rows {
			var lo, hi *float64
			if r["lo"] != nil {
				v := asFloat(r["lo"])
				lo = &v
			}
			if r["hi"] != nil {
				v := asFloat(r["hi"])
				hi = &v
			}
			out = append(out, presetItem{
				Kind: asString(r["kind"]), Label: asString(r["label"]), Lo: lo, Hi: hi,
				Enabled: store.ToInt(r["enabled"]) == 1, Sort: store.ToInt(r["sort"]),
			})
		}
		return out
	}
	return append(append([]presetItem{}, defaultPricePresets...), defaultRatingPresets...)
}

// KeywordOptions 前台筛选配置：启用分组布局 + 关键词组 + 常驻档位
func (s *ContentService) KeywordOptions() (map[string]interface{}, error) {
	groups := s.allFilterGroups()
	enabled := make([]filterGroup, 0, len(groups))
	for _, g := range groups {
		if g.Enabled {
			enabled = append(enabled, g)
		}
	}
	layout := make([]map[string]interface{}, 0, len(enabled))
	for _, g := range enabled {
		layout = append(layout, map[string]interface{}{"key": g.GroupKey, "label": g.Label, "sort": g.Sort})
	}
	isSystem := func(key string) bool {
		for _, k := range systemGroups {
			if k == key {
				return true
			}
		}
		return false
	}
	kwGroups := make([]map[string]interface{}, 0)
	keywordsByGroup := map[string][]string{}
	for _, g := range enabled {
		if isSystem(g.GroupKey) {
			continue
		}
		kws := append([]string{}, defaultKeywords[g.GroupKey]...)
		if len(kws) == 0 {
			kws = []string{}
		}
		keywordsByGroup[g.GroupKey] = kws
		kwGroups = append(kwGroups, map[string]interface{}{
			"key": g.GroupKey, "label": g.Label, "sort": g.Sort, "keywords": kws,
		})
	}
	// 数据库配置关键词优先（空组保留兜底）
	rows, err := s.db.Query("SELECT group_key, name FROM filter_option WHERE enabled = 1 ORDER BY sort, id")
	if err == nil {
		bucket := map[string][]string{}
		for _, r := range rows {
			k := asString(r["group_key"])
			bucket[k] = append(bucket[k], asString(r["name"]))
		}
		for _, g := range kwGroups {
			k := g["key"].(string)
			if len(bucket[k]) > 0 {
				g["keywords"] = bucket[k]
				keywordsByGroup[k] = bucket[k]
			}
		}
	}
	taste := keywordsByGroup["taste"]
	if taste == nil {
		taste = []string{}
	}
	taboo := keywordsByGroup["taboo"]
	if taboo == nil {
		taboo = []string{}
	}

	presets := s.allPresets()
	priceOut := make([]map[string]interface{}, 0)
	ratingOut := make([]map[string]interface{}, 0)
	for _, p := range presets {
		if !p.Enabled {
			continue
		}
		if p.Kind == "price" {
			priceOut = append(priceOut, map[string]interface{}{"label": p.Label, "lo": p.Lo, "hi": p.Hi})
		} else if p.Kind == "rating" {
			ratingOut = append(ratingOut, map[string]interface{}{"label": p.Label, "min": p.Lo})
		}
	}
	if len(priceOut) == 0 {
		for _, p := range defaultPricePresets {
			priceOut = append(priceOut, map[string]interface{}{"label": p.Label, "lo": p.Lo, "hi": p.Hi})
		}
	}
	if len(ratingOut) == 0 {
		for _, p := range defaultRatingPresets {
			ratingOut = append(ratingOut, map[string]interface{}{"label": p.Label, "min": p.Lo})
		}
	}
	return map[string]interface{}{
		"layout": layout, "groups": kwGroups, "taste": taste, "taboo": taboo,
		"presets": map[string]interface{}{"price": priceOut, "rating": ratingOut},
	}, nil
}
