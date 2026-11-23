// Package service · 内容底座：点位 / 档口 / 菜品浏览、地图、分类。
// SQL 与 Node 版 backend/src/services/content.service.js 保持一致（同一数据源、同一口径）。
package service

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// safeDimKey 维度 key 白名单：小写字母开头，仅字母/数字/下划线（拼进 SQL 的 JSON 路径，防注入）
var safeDimKey = regexp.MustCompile(`^[a-z][a-z0-9_]{0,29}$`)

// ContentService 内容底座服务
type ContentService struct {
	db  *store.DB
	dim *DimensionService
	// pageSize 分页大小（与 Node 的 list_canteens 一致：每页 10 条）
	pageSize int
	// minSamples 高分口碑门槛（样本 < minSamples 不进高分口碑），与 config.numbers.MIN_SAMPLES 一致
	minSamples int
}

// NewContentService 构造
func NewContentService(db *store.DB, dim *DimensionService) *ContentService {
	return &ContentService{db: db, dim: dim, pageSize: 10, minSamples: 3}
}

// CanteenFilters 点位筛选条件（口味/忌口标签）
type CanteenFilters struct {
	Taste []string
	Taboo []string
}

// basicSorts 点位基础排序（与 Node 的 CANTEEN_BASIC_SORTS 一致）
var basicSorts = map[string]string{
	"new":       "c.id DESC",
	"hot":       "IFNULL(ca.rc, 0) DESC, c.id ASC",
	"priceAsc":  "c.avg_price IS NULL, c.avg_price ASC, c.id ASC",
	"priceDesc": "c.avg_price IS NULL, c.avg_price DESC, c.id ASC",
}

// ListCanteens 点位列表。
// page <= 0 表示不分页（旧接口 GET /canteens 返回全量数组）；
// page > 0 返回分页对象 {list,total,page,size}（GET /api/points 口径）。
func (s *ContentService) ListCanteens(canteenType *int, sort string, page int, f CanteenFilters) (interface{}, error) {
	dims, err := s.dim.All()
	if err != nil {
		return nil, err
	}
	dimKeys := make([]string, 0, len(dims))
	for _, d := range dims {
		if safeDimKey.MatchString(d.Key) {
			dimKeys = append(dimKeys, d.Key)
		}
	}

	sortKey := sort
	if sortKey == "" {
		sortKey = "comprehensive"
	}
	basicSort, hasBasic := basicSorts[sortKey]
	if sortKey != "comprehensive" && !hasBasic && !contains(dimKeys, sortKey) {
		return nil, response.Invalid("sort 取值不合法")
	}

	where := []string{"c.enabled = 1"}
	params := []interface{}{}

	if canteenType != nil {
		where = append(where, "c.type = ?")
		params = append(params, *canteenType)
	}

	if taste := trimList(f.Taste, 8); len(taste) > 0 {
		conds := make([]string, len(taste))
		for i := range taste {
			conds[i] = "FIND_IN_SET(?, REPLACE(d.taste_tags, \"，\", \",\"))"
			params = append(params, taste[i])
		}
		where = append(where, `EXISTS (SELECT 1 FROM dish d JOIN station s ON s.id = d.station_id
            WHERE s.canteen_id = c.id AND d.status = 0 AND (`+strings.Join(conds, " OR ")+`))`)
	}
	if taboo := trimList(f.Taboo, 8); len(taboo) > 0 {
		conds := make([]string, len(taboo))
		for i := range taboo {
			conds[i] = "FIND_IN_SET(?, REPLACE(d.taboo_tags, \"，\", \",\"))"
			params = append(params, taboo[i])
		}
		where = append(where, `EXISTS (SELECT 1 FROM dish d JOIN station s ON s.id = d.station_id
            WHERE s.canteen_id = c.id AND d.status = 0 AND (`+strings.Join(conds, " OR ")+`))`)
	}

	dimCols := make([]string, 0, len(dimKeys))
	for _, k := range dimKeys {
		dimCols = append(dimCols, fmt.Sprintf(
			"SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(sm.dim_sums, '$.%s')) AS DECIMAL(10,2))) AS `%s_sum`", k, k))
	}

	agg := `LEFT JOIN (
            SELECT s.canteen_id AS cid, SUM(sm.review_count) AS rc,
                   SUM(sm.rating_avg * sm.review_count) AS score_sum`
	if len(dimCols) > 0 {
		agg += ", " + strings.Join(dimCols, ", ")
	}
	agg += `
            FROM review_summary sm
            JOIN dish d ON d.id = sm.subject_id
            JOIN station s ON s.id = d.station_id
            WHERE sm.subject_type = 0 AND sm.review_count > 0
            GROUP BY s.canteen_id
        ) ca ON ca.cid = c.id`

	base := `FROM canteen c
        LEFT JOIN review_summary pts ON pts.subject_type = 2 AND pts.subject_id = c.id
        ` + agg + `
        WHERE ` + strings.Join(where, " AND ")

	selectSQL := `SELECT c.id, c.name, c.type, c.campus, c.location, c.avg_price, c.cover_object_key,
                c.lat, c.lng, c.tags,
                (SELECT COUNT(*) FROM station s WHERE s.canteen_id = c.id AND s.status < 2) AS station_count,
                (SELECT ROUND(AVG(sm.rating_avg), 2) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                  WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS avg_score,
                (SELECT SUM(sm.review_count) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                  WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS review_count,
                pts.rating_avg AS point_rating_avg`

	var sortExpr, orderBy string
	if hasBasic {
		orderBy = "ORDER BY " + basicSort + ", c.type ASC"
	} else {
		if sortKey == "comprehensive" {
			sortExpr = "(IFNULL(ca.score_sum, 0) / NULLIF(ca.rc, 0))"
		} else {
			sortExpr = fmt.Sprintf("(IFNULL(ca.`%s_sum`, 0) / NULLIF(ca.rc, 0))", sortKey)
		}
		orderBy = "ORDER BY " + sortExpr + " DESC, c.type ASC, c.id ASC"
	}

	if page <= 0 {
		rows, err := s.db.Query(selectSQL+" "+base+" "+orderBy, params...)
		if err != nil {
			return nil, err
		}
		return mapRows(rows), nil
	}

	totalRow, err := s.db.QueryOne("SELECT COUNT(*) c "+base, params...)
	if err != nil {
		return nil, err
	}
	offset := (page - 1) * s.pageSize
	rows, err := s.db.Query(selectSQL+" "+base+" "+orderBy+" LIMIT ? OFFSET ?",
		append(params, s.pageSize, offset)...)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"list":  mapRows(rows),
		"total": asInt(totalRow["c"]),
		"page":  page,
		"size":  s.pageSize,
	}, nil
}

// mapRows 把标签 JSON 解析成字符串数组，与 Node 的 parse_tags 一致
func mapRows(rows []store.Row) []store.Row {
	out := make([]store.Row, 0, len(rows))
	for _, r := range rows {
		r["tags"] = parseTags(r["tags"])
		out = append(out, r)
	}
	return out
}

// parseTags 兼容 JSON 字符串与数组两种形态，输出字符串数组（最多 8 个）
func parseTags(v interface{}) []string {
	var arr []interface{}
	switch x := v.(type) {
	case []byte:
		if err := json.Unmarshal(x, &arr); err != nil {
			return []string{}
		}
	case string:
		if x == "" {
			return []string{}
		}
		if err := json.Unmarshal([]byte(x), &arr); err != nil {
			return []string{}
		}
	case []interface{}:
		arr = x
	default:
		return []string{}
	}
	out := make([]string, 0, len(arr))
	for _, it := range arr {
		if s, ok := it.(string); ok && s != "" {
			out = append(out, s)
			if len(out) >= 8 {
				break
			}
		}
	}
	return out
}

// PointsMapResult 地图分组
type PointsMapResult struct {
	Area   string        `json:"area"`
	Points []PointMarker `json:"points"`
}

// PointMarker 地图标记（kind: canteen / station）
type PointMarker struct {
	ID        interface{} `json:"id"`
	Name      string      `json:"name"`
	Lat       float64     `json:"lat"`
	Lng       float64     `json:"lng"`
	Type      int         `json:"type"`
	Kind      string      `json:"kind"`
	CanteenID interface{} `json:"canteenId,omitempty"`
}

// PointsMap 点位地图：在架且有坐标的点位按 campus 分组，另附有导览坐标的营业档口
func (s *ContentService) PointsMap() ([]PointsMapResult, error) {
	rows, err := s.db.Query(
		`SELECT id, name, type, campus, lat, lng FROM canteen
         WHERE enabled = 1 AND lat IS NOT NULL AND lng IS NOT NULL
         ORDER BY campus, id`)
	if err != nil {
		return nil, err
	}
	stations, err := s.db.Query(
		`SELECT s.id, s.name, s.lat, s.lng, s.canteen_id, c.campus, c.type
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         WHERE s.status < 2 AND c.enabled = 1 AND s.lat IS NOT NULL AND s.lng IS NOT NULL
         ORDER BY s.id`)
	if err != nil {
		return nil, err
	}

	areas := []PointsMapResult{}
	index := map[string]int{}
	groupOf := func(campus string) int {
		if i, ok := index[campus]; ok {
			return i
		}
		areas = append(areas, PointsMapResult{Area: campus, Points: []PointMarker{}})
		index[campus] = len(areas) - 1
		return len(areas) - 1
	}

	for _, r := range rows {
		i := groupOf(asString(r["campus"]))
		areas[i].Points = append(areas[i].Points, PointMarker{
			ID: r["id"], Name: asString(r["name"]),
			Lat: asFloat(r["lat"]), Lng: asFloat(r["lng"]),
			Type: asInt(r["type"]), Kind: "canteen",
		})
	}
	for _, r := range stations {
		i := groupOf(asString(r["campus"]))
		areas[i].Points = append(areas[i].Points, PointMarker{
			ID: r["id"], Name: asString(r["name"]),
			Lat: asFloat(r["lat"]), Lng: asFloat(r["lng"]),
			Type: asInt(r["type"]), Kind: "station",
			CanteenID: r["canteen_id"],
		})
	}
	return areas, nil
}

// CanteenDetail 食堂详情（档口列表 + 动态公告）
func (s *ContentService) CanteenDetail(id int64) (map[string]interface{}, error) {
	canteen, err := s.db.QueryOne(
		"SELECT id, name, type, campus, location, avg_price, business_hours, cover_object_key, tags FROM canteen WHERE id = ? AND enabled = 1",
		id)
	if err != nil {
		return nil, err
	}
	if canteen == nil {
		return nil, response.NotFound("食堂不存在")
	}
	canteen["tags"] = parseTags(canteen["tags"])

	stations, err := s.db.Query(
		`SELECT s.id, s.name, s.category, s.status, sm.rating_avg, sm.review_count
         FROM station s
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.canteen_id = ? AND s.status < 2 ORDER BY s.id`, id)
	if err != nil {
		return nil, err
	}

	posts, err := s.db.Query(
		`SELECT p.id, p.station_id, s.name AS station_name, p.type, p.content, p.created_at
         FROM station_post p JOIN station s ON s.id = p.station_id
         WHERE s.canteen_id = ? AND (p.ends_at IS NULL OR p.ends_at > NOW())
         ORDER BY p.created_at DESC LIMIT 20`, id)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"canteen":  canteen,
		"stations": stations,
		"posts":    posts,
	}, nil
}

func contains(list []string, v string) bool {
	for _, it := range list {
		if it == v {
			return true
		}
	}
	return false
}

func trimList(list []string, max int) []string {
	out := make([]string, 0, len(list))
	for _, it := range list {
		if s := strings.TrimSpace(it); s != "" {
			out = append(out, s)
			if len(out) >= max {
				break
			}
		}
	}
	return out
}
