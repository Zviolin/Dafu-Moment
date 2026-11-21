// Package handler HTTP 层：只做参数解析与响应封装，业务逻辑在 service 层。
// 路由使用 Go 1.22+ 的 ServeMux（原生支持方法与路径参数，无需第三方路由库）。
package handler

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// ContentHandler 内容类接口
type ContentHandler struct {
	svc *service.ContentService
}

// NewContentHandler 构造
func NewContentHandler(svc *service.ContentService) *ContentHandler {
	return &ContentHandler{svc: svc}
}

// Health 健康检查（与 Node 版同信封，含 UTC 时间戳）
func (h *ContentHandler) Health(w http.ResponseWriter, r *http.Request) {
	response.OK(w, map[string]interface{}{
		"status": "up",
		"time":   time.Now().UTC().Format("2006-01-02T15:04:05.000Z"),
	})
}

// Canteens 旧口径点位列表：GET /api/canteens 返回全量数组；带 page 时返回分页
func (h *ContentHandler) Canteens(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var typ *int
	if v := q.Get("type"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			typ = &n
		}
	}
	page := 0
	if v := q.Get("page"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			page = n
		}
	}
	data, err := h.svc.ListCanteens(typ, q.Get("sort"), page, service.CanteenFilters{
		Taste: service.SplitCSV(q.Get("taste")),
		Taboo: service.SplitCSV(q.Get("taboo")),
	})
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Points 新口径点位列表：GET /api/points 分页返回 {list,total,page,size}
func (h *ContentHandler) Points(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var typ *int
	if v := q.Get("type"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			typ = &n
		}
	}
	page := 1
	if v := q.Get("page"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			page = n
		}
	}
	data, err := h.svc.ListCanteens(typ, q.Get("sort"), page, service.CanteenFilters{
		Taste: service.SplitCSV(q.Get("taste")),
		Taboo: service.SplitCSV(q.Get("taboo")),
	})
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// PointsMap 点位地图（按 campus 分组，含档口级标记）
func (h *ContentHandler) PointsMap(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.PointsMap()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CanteenDetail 点位详情
func (h *ContentHandler) CanteenDetail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("点位 ID 不合法"))
		return
	}
	data, serr := h.svc.CanteenDetail(id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Dishes 菜品筛选
func (h *ContentHandler) Dishes(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page := 1
	if v := q.Get("page"); v != "" {
		if n, e := strconv.Atoi(v); e == nil && n > 0 {
			page = n
		}
	}
	pageSize := 12
	if v := q.Get("pageSize"); v != "" {
		if n, e := strconv.Atoi(v); e == nil && n > 0 {
			pageSize = n
		}
	}
	recommended := q.Get("recommended") == "1" || q.Get("recommended") == "true"

	data, err := h.svc.FilterDishes(service.DishFilters{
		CanteenID:      service.ParseInt64Ptr(q.Get("canteenId")),
		StationID:      service.ParseInt64Ptr(q.Get("stationId")),
		Query:          q.Get("q"),
		Category:       q.Get("category"),
		CanteenType:    service.ParseIntPtr(q.Get("canteenType")),
		Recommended:    recommended,
		Taste:          service.SplitCSV(q.Get("taste")),
		Taboo:          service.SplitCSV(q.Get("taboo")),
		PriceMin:       service.ParseFloatPtr(q.Get("priceMin")),
		PriceMax:       service.ParseFloatPtr(q.Get("priceMax")),
		RatingMin:      service.ParseFloatPtr(q.Get("ratingMin")),
		RatingMax:      service.ParseFloatPtr(q.Get("ratingMax")),
		Sort:           q.Get("sort"),
		BusinessStatus: q.Get("businessStatus"),
		Page:           page,
		PageSize:       pageSize,
	})
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DishDetail 菜品详情
func (h *ContentHandler) DishDetail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("菜品 ID 不合法"))
		return
	}
	data, serr := h.svc.DishDetail(id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Dimensions 评分维度：GET /api/dimensions?type=N&withData=1
// 输出只含 {id,key,name,weight,sort}，与 Node 路由的投影一致。
func (h *ContentHandler) Dimensions(dim *service.DimensionService) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		var dims []service.Dimension
		var err error
		if v := q.Get("type"); v != "" {
			n, convErr := strconv.Atoi(v)
			if convErr != nil {
				response.Fail(w, response.Invalid("type 取值不合法"))
				return
			}
			dims, err = dim.ForType(n)
		} else {
			dims, err = dim.All()
		}
		if err != nil {
			response.Fail(w, err)
			return
		}
		if q.Get("withData") == "1" {
			dims = dim.WithData(dims)
		}
		response.OK(w, service.Public(dims))
	}
}

// Search 统一关键词搜索：GET /api/search?q=xxx
func (h *ContentHandler) Search(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	data, err := h.svc.Search(q)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// HotKeywords 热搜词：GET /api/search/hot
func (h *ContentHandler) HotKeywords(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.HotKeywords()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Categories 品类聚合：GET /api/categories
func (h *ContentHandler) Categories(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.Categories()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// FilterOptions 筛选项可用性：GET /api/filters/options
func (h *ContentHandler) FilterOptions(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.FilterOptions()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Recommendations 首页推荐：GET /api/recommendations（可选登录，登录后按收藏偏好）
func (h *ContentHandler) Recommendations(w http.ResponseWriter, r *http.Request) {
	var uid int64
	if u := middleware.FromContext(r.Context()); u != nil {
		if v, ok := u["id"]; ok {
			switch x := v.(type) {
			case int64:
				uid = x
			case float64:
				uid = int64(x)
			}
		}
	}
	data, err := h.svc.Recommendations(uid)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Rankings 校园口碑榜：GET /api/rankings?period=week&dim=hot&limit=10
func (h *ContentHandler) Rankings(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 10
	if v := q.Get("limit"); v != "" {
		if n, e := strconv.Atoi(v); e == nil && n > 0 {
			limit = n
		}
	}
	data, err := h.svc.Rankings(q.Get("period"), q.Get("dim"), limit)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Stations 档口列表：GET /api/stations
func (h *ContentHandler) Stations(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.Stations()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// StationDetail 档口详情：GET /api/stations/{id}
func (h *ContentHandler) StationDetail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("档口 id 不合法"))
		return
	}
	data, serr := h.svc.StationDetail(id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// StationCompare 档口对比：GET /api/stations/compare?ids=1,2
func (h *ContentHandler) StationCompare(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimSpace(r.URL.Query().Get("ids"))
	if raw == "" {
		response.Fail(w, response.Invalid("ids 不能为空"))
		return
	}
	parts := strings.Split(raw, ",")
	ids := make([]int64, 0, len(parts))
	seen := map[int64]bool{}
	for _, p := range parts {
		n, err := strconv.ParseInt(strings.TrimSpace(p), 10, 64)
		if err != nil || n <= 0 {
			response.Fail(w, response.Invalid("ids 需为正整数"))
			return
		}
		if seen[n] {
			response.Fail(w, response.Invalid("ids 不能重复"))
			return
		}
		seen[n] = true
		ids = append(ids, n)
	}
	if len(ids) < 2 || len(ids) > 4 {
		response.Fail(w, response.Invalid("对比对象需 2~4 个"))
		return
	}
	data, err := h.svc.CompareStations(ids)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// FilterKeywords 筛选关键词：GET /api/filters/keywords
func (h *ContentHandler) FilterKeywords(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.KeywordOptions()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// decodeJSON 解析请求体（后续写接口用）
func decodeJSON(r *http.Request, v interface{}) error {
	defer r.Body.Close()
	return json.NewDecoder(r.Body).Decode(v)
}
