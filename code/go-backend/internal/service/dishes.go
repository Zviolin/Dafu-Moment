// Package service · 菜品筛选与详情（与 Node 版 content.service.js 的 filter_dishes/dish_detail 同口径）。
package service

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// DishFilters 菜品筛选条件
type DishFilters struct {
	CanteenID      *int64
	StationID      *int64
	Query          string
	Category       string
	CanteenType    *int
	Recommended    bool
	Taste          []string
	Taboo          []string
	PriceMin       *float64
	PriceMax       *float64
	RatingMin      *float64
	RatingMax      *float64
	Sort           string
	BusinessStatus string
	Page           int
	PageSize       int
}

// dishesOrderBy 固定排序（每个都带 id 兜底，保证分页稳定不重复不遗漏）
var dishesOrderBy = map[string]string{
	"comprehensive": "sm.rating_avg DESC, sm.review_count DESC, d.id ASC",
	"new":           "d.first_seen_at DESC, d.id DESC",
	"hot":           "sm.review_count DESC, d.id ASC",
	"priceAsc":      "d.price ASC, d.id ASC",
	"priceDesc":     "d.price DESC, d.id ASC",
}

// FilterDishes 菜品筛选（分页返回 {list,total,page,pageSize}）
func (s *ContentService) FilterDishes(f DishFilters) (map[string]interface{}, error) {
	page := f.Page
	if page < 1 {
		page = 1
	}
	pageSize := f.PageSize
	if pageSize <= 0 {
		pageSize = 12
	}
	if pageSize > 50 {
		pageSize = 50
	}

	businessStatus := f.BusinessStatus
	switch businessStatus {
	case "", "all":
		businessStatus = "all"
	case "open", "closed":
	default:
		return nil, response.Invalid("businessStatus 取值不合法")
	}
	stationCond := "s.status < 2"
	if businessStatus == "open" {
		stationCond = "s.status = 0"
	} else if businessStatus == "closed" {
		stationCond = "s.status = 1"
	}

	where := []string{"d.status = 0"}
	params := []interface{}{}

	if f.StationID != nil {
		where = append(where, "d.station_id = ?")
		params = append(params, *f.StationID)
	}
	if f.CanteenID != nil {
		where = append(where, "s.canteen_id = ?")
		params = append(params, *f.CanteenID)
	}
	if f.CanteenType != nil {
		t := *f.CanteenType
		if t < 0 || t > 4 {
			return nil, response.Invalid("canteenType 取值不合法")
		}
		where = append(where, "c.type = ?")
		params = append(params, t)
	}
	if f.Category != "" {
		where = append(where, "s.category = ?")
		params = append(params, f.Category)
	}
	if kw := strings.TrimSpace(f.Query); kw != "" {
		like := "%" + kw + "%"
		where = append(where, `(d.name LIKE ? OR s.name LIKE ? OR s.category LIKE ? OR c.name LIKE ?
            OR d.taste_tags LIKE ? OR d.taboo_tags LIKE ?)`)
		params = append(params, like, like, like, like, like, like)
	}
	if f.Recommended {
		where = append(where, "d.is_recommended = 1")
	}
	for _, t := range f.Taste {
		where = append(where, `FIND_IN_SET(?, REPLACE(d.taste_tags, " ", ""))`)
		params = append(params, strings.TrimSpace(t))
	}
	for _, t := range f.Taboo {
		where = append(where, `FIND_IN_SET(?, REPLACE(d.taboo_tags, " ", ""))`)
		params = append(params, strings.TrimSpace(t))
	}
	if f.PriceMin != nil {
		where = append(where, "d.price >= ?")
		params = append(params, *f.PriceMin)
	}
	if f.PriceMax != nil {
		where = append(where, "d.price <= ?")
		params = append(params, *f.PriceMax)
	}
	if f.RatingMin != nil && *f.RatingMin > 0 {
		where = append(where, "sm.rating_avg >= ? AND sm.review_count >= 3")
		params = append(params, *f.RatingMin)
	}
	if f.RatingMax != nil && *f.RatingMax < 5 {
		where = append(where, "sm.rating_avg <= ? AND sm.review_count >= 3")
		params = append(params, *f.RatingMax)
	}

	sortKey := f.Sort
	if sortKey == "" {
		sortKey = "comprehensive"
	}
	orderBy, ok := dishesOrderBy[sortKey]
	if !ok {
		// 「优先」维度排序：按该维度单条评价均分降序
		dims, err := s.dim.All()
		if err != nil {
			return nil, err
		}
		found := false
		for _, d := range dims {
			if d.Key == sortKey && safeDimKey.MatchString(d.Key) {
				orderBy = fmt.Sprintf(
					"(IFNULL(CAST(JSON_UNQUOTE(JSON_EXTRACT(sm.dim_sums, '$.%s')) AS DECIMAL(12,2)), 0) / NULLIF(sm.review_count, 0)) DESC, sm.rating_avg DESC, d.id ASC",
					d.Key)
				found = true
				break
			}
		}
		if !found {
			orderBy = dishesOrderBy["comprehensive"]
		}
	}

	base := `FROM dish d
        JOIN station s ON s.id = d.station_id AND ` + stationCond + `
        JOIN canteen c ON c.id = s.canteen_id
        LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
        WHERE ` + strings.Join(where, " AND ")

	totalRow, err := s.db.QueryOne("SELECT COUNT(*) c "+base, params...)
	if err != nil {
		return nil, err
	}

	list, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.taste_tags, d.taboo_tags, d.cover_object_key,
                d.is_recommended AS isRecommended,
                d.first_seen_at, s.name AS station_name, s.id AS station_id, c.id AS canteen_id, c.name AS canteen_name,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         `+base+`
         ORDER BY `+orderBy+`
         LIMIT ? OFFSET ?`,
		append(params, pageSize, (page-1)*pageSize)...)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"list":     list,
		"total":    asInt(totalRow["c"]),
		"page":     page,
		"pageSize": pageSize,
	}, nil
}

// DishDetail 菜品详情（summary + 标签云 + 首评实拍兜底封面 + 所属档口/点位）
func (s *ContentService) DishDetail(id int64) (map[string]interface{}, error) {
	dish, err := s.db.QueryOne(
		`SELECT d.*, s.name AS station_name, s.id AS station_id, c.id AS canteen_id, c.name AS canteen_name, c.type AS canteen_type
         FROM dish d JOIN station s ON s.id = d.station_id JOIN canteen c ON c.id = s.canteen_id
         WHERE d.id = ? AND d.status = 0`, id)
	if err != nil {
		return nil, err
	}
	if dish == nil {
		return nil, response.NotFound("菜品不存在或已下架")
	}
	dish["isRecommended"] = asInt(dish["is_recommended"]) == 1

	var summary map[string]interface{}
	row, err := s.db.QueryOne(
		"SELECT * FROM review_summary WHERE subject_type = 0 AND subject_id = ?", id)
	if err != nil {
		return nil, err
	}
	if row != nil {
		summary = parseSummary(row)
	}

	// 标签云：评价 tags 频次 Top8（逗号拆分最多 5 段，与 Node 的 numbers 联表等价）
	tags, err := s.db.Query(
		`SELECT tag, COUNT(*) c FROM (
            SELECT SUBSTRING_INDEX(SUBSTRING_INDEX(tags, ',', numbers.n), ',', -1) AS tag
            FROM review
            JOIN (SELECT 1 n UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5) numbers
              ON numbers.n <= LENGTH(tags) - LENGTH(REPLACE(tags, ',', '')) + 1
            WHERE subject_type = 0 AND subject_id = ? AND status = 0 AND tags <> ''
         ) t GROUP BY tag ORDER BY c DESC LIMIT 8`, id)
	if err != nil {
		return nil, err
	}

	// 首评实拍兜底封面
	firstImg, err := s.db.QueryOne(
		`SELECT object_key FROM review_image ri JOIN review r ON r.id = ri.review_id
         WHERE r.subject_type = 0 AND r.subject_id = ? AND ri.status = 0 LIMIT 1`, id)
	if err != nil {
		return nil, err
	}
	var fallbackCover interface{}
	if firstImg != nil {
		fallbackCover = firstImg["object_key"]
	}

	return map[string]interface{}{
		"dish":          dish,
		"summary":       summary,
		"tags":          tags,
		"fallbackCover": fallbackCover,
	}, nil
}

// parseSummary 与 Node 的 parse_summary 一致：dim_sums 若是 JSON 字符串则解析为对象，
// 其余字段原样透传；解析失败时 dim_sums 为空对象（不是 null）。
func parseSummary(row map[string]interface{}) map[string]interface{} {
	out := make(map[string]interface{}, len(row)+1)
	for k, v := range row {
		out[k] = v
	}
	var dimSums map[string]interface{}
	switch x := row["dim_sums"].(type) {
	case string:
		if err := json.Unmarshal([]byte(x), &dimSums); err != nil || dimSums == nil {
			dimSums = map[string]interface{}{}
		}
	case []byte:
		if err := json.Unmarshal(x, &dimSums); err != nil || dimSums == nil {
			dimSums = map[string]interface{}{}
		}
	case map[string]interface{}:
		dimSums = x
	default:
		dimSums = map[string]interface{}{}
	}
	out["dim_sums"] = dimSums
	return out
}

// ParseIntPtr 查询参数转 *int（空串返回 nil）
func ParseIntPtr(v string) *int {
	if v == "" {
		return nil
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return nil
	}
	return &n
}

// ParseInt64Ptr 查询参数转 *int64
func ParseInt64Ptr(v string) *int64 {
	if v == "" {
		return nil
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return nil
	}
	return &n
}

// ParseFloatPtr 查询参数转 *float64
func ParseFloatPtr(v string) *float64 {
	if v == "" {
		return nil
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return nil
	}
	return &f
}

// SplitCSV 逗号分隔参数转字符串数组
func SplitCSV(v string) []string {
	if v == "" {
		return []string{}
	}
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return out
}

var _ = store.Row{}
