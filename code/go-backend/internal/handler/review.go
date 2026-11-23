// Package handler · 点评接口（列表 / 详情 / 发布 / 修改 / 删除 / 投票 / 点赞 / 申诉）。
package handler

import (
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

var reDimSort = regexp.MustCompile(`^dim:[a-z_]+$`)

// ReviewHandler 点评接口
type ReviewHandler struct {
	svc *service.ReviewService
}

// NewReviewHandler 构造
func NewReviewHandler(svc *service.ReviewService) *ReviewHandler {
	return &ReviewHandler{svc: svc}
}

// viewerID 当前登录人 id；未登录返回 nil
func viewerID(r *http.Request) *int64 {
	u := middleware.FromContext(r.Context())
	if u == nil {
		return nil
	}
	id := toInt64(u["id"])
	if id <= 0 {
		return nil
	}
	return &id
}

func toInt64(v interface{}) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case float64:
		return int64(x)
	case int:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(x, 10, 64)
		return n
	}
	return 0
}

// List GET /api/reviews?subjectType=&subjectId=&sort=&page=&size=
func (h *ReviewHandler) List(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var subjType, subjID interface{}
	if q.Has("subjectType") || q.Has("subjectId") {
		st, ok1 := parseNumber(q.Get("subjectType"))
		si, ok2 := parseNumber(q.Get("subjectId"))
		if !ok1 || !ok2 || !isInteger(st) || !isInteger(si) {
			response.Fail(w, response.Invalid("subject 参数不合法"))
			return
		}
		if st != 0 && st != 1 && st != 2 {
			response.Fail(w, response.Invalid("subjectType 需为 0/1/2"))
			return
		}
		subjType, subjID = int64(st), int64(si)
	}
	sort := q.Get("sort")
	if sort == "" {
		sort = "new"
	}
	if sort != "hot" && sort != "new" && !reDimSort.MatchString(sort) {
		response.Fail(w, response.Invalid("sort 仅支持 hot / new / dim:<维度>"))
		return
	}
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 20)
	if size < 1 {
		size = 1
	}
	if size > 50 {
		size = 50
	}
	data, err := h.svc.ListReviews(subjType, subjID, sort, page, size, viewerID(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Detail GET /api/reviews/{id}
func (h *ReviewHandler) Detail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("id 不合法"))
		return
	}
	data, serr := h.svc.GetReview(id, viewerID(r))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	if data == nil {
		response.Fail(w, response.NotFound("点评不存在"))
		return
	}
	response.OK(w, data)
}

// Create POST /api/reviews
func (h *ReviewHandler) Create(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	if statusOf(u) != 0 {
		response.Fail(w, response.Banned("当前状态不可发布"))
		return
	}
	in, err := parseReviewInput(r)
	if err != nil {
		response.Fail(w, err)
		return
	}
	data, serr := h.svc.CreateReview(r.Context(), toInt64(u["id"]), in)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Update PUT /api/reviews/{id}
func (h *ReviewHandler) Update(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("id 不合法"))
		return
	}
	in, perr := parseReviewInput(r)
	if perr != nil {
		response.Fail(w, perr)
		return
	}
	data, serr := h.svc.UpdateReview(r.Context(), toInt64(u["id"]), id, in)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Delete DELETE /api/reviews/{id}
func (h *ReviewHandler) Delete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("id 不合法"))
		return
	}
	if err := h.svc.DeleteReview(toInt64(u["id"]), id); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// VoteStatus GET /api/reviews/{id}/vote-status
func (h *ReviewHandler) VoteStatus(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.VoteStatus(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Vote POST /api/reviews/{id}/vote
func (h *ReviewHandler) Vote(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	var body map[string]interface{}
	if derr := decodeJSON(r, &body); derr != nil {
		body = map[string]interface{}{}
	}
	v, ok := parseNumberValue(body["value"])
	if !ok || (v != 1 && v != -1 && v != 0) {
		response.Fail(w, response.Invalid("value 需为 1/-1/0"))
		return
	}
	data, serr := h.svc.Vote(r.Context(), toInt64(u["id"]), id, int(v))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Like POST /api/reviews/{id}/like
func (h *ReviewHandler) Like(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.ToggleLike(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Appeal POST /api/reviews/{id}/appeal
func (h *ReviewHandler) Appeal(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.Appeal(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// PointReviews GET /api/points/{id}/reviews（= subjectType=2 的评价列表）
func (h *ReviewHandler) PointReviews(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("点位 ID 不合法"))
		return
	}
	q := r.URL.Query()
	sort := q.Get("sort")
	if sort == "" {
		sort = "new"
	}
	if sort != "hot" && sort != "new" && !reDimSort.MatchString(sort) {
		response.Fail(w, response.Invalid("sort 仅支持 hot / new / dim:<维度>"))
		return
	}
	page := pageInt(q.Get("page"), 1)
	data, serr := h.svc.ListReviews(int64(2), id, sort, page, 20, viewerID(r))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// MyReviews GET /api/me/reviews：我的评价列表（含待人工/已下架）
func (h *ReviewHandler) MyReviews(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.MyReviews(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

/* ---------------- 入参解析 ---------------- */

func parseReviewInput(r *http.Request) (service.ReviewInput, error) {
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	var in service.ReviewInput

	// Node 的 Number(b.subjectType)：缺省 → NaN → assert_subject_exists 报 40001
	st, ok := parseNumberValue(b["subjectType"])
	if !ok || !isInteger(st) {
		return in, response.Invalid("subjectType 不合法")
	}
	in.SubjectType = int(st)
	si, _ := parseNumberValue(b["subjectId"])
	in.SubjectID = int64(si)

	if raw, ok := b["dimensionScores"].(map[string]interface{}); ok {
		in.DimensionScores = raw
	} else {
		in.DimensionScores = map[string]interface{}{}
	}
	content := stringValue(b["content"])
	in.Content = truncateRune(content, 1000)
	in.IsAnonymous = truthy(b["isAnonymous"])
	in.Tags = stringList(b["tags"], 5)
	in.ImageKeys = stringList(b["imageKeys"], 3)
	return in, nil
}

// parseNumber 查询参数 → 数字（缺省/非法返回 false）
func parseNumber(s string) (float64, bool) {
	if s == "" {
		return 0, false
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(f) {
		return 0, false
	}
	return f, true
}

func parseNumberValue(v interface{}) (float64, bool) {
	switch x := v.(type) {
	case nil:
		return 0, false
	case float64:
		return x, !math.IsNaN(x)
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return 0, false
		}
		return f, !math.IsNaN(f)
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	}
	return 0, false
}

func isInteger(f float64) bool {
	return !math.IsNaN(f) && f == math.Trunc(f)
}

func truthy(v interface{}) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case int:
		return x != 0
	case int64:
		return x != 0
	case string:
		return x != ""
	}
	return true
}

func stringValue(v interface{}) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(x)
	}
	return ""
}

// stringList 数组 → 字符串数组（截断到 n 个；非数组 → 空）
func stringList(v interface{}, n int) []string {
	arr, ok := v.([]interface{})
	if !ok {
		return []string{}
	}
	if len(arr) > n {
		arr = arr[:n]
	}
	out := make([]string, 0, len(arr))
	for _, it := range arr {
		out = append(out, stringValue(it))
	}
	return out
}

func truncateRune(s string, n int) string {
	runes := []rune(s)
	if len(runes) <= n {
		return s
	}
	return string(runes[:n])
}

// pageInt 非负整数分页参数（非法/缺省 → def）
func pageInt(v string, def int) int {
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 {
		return def
	}
	return n
}

func statusOf(u map[string]interface{}) int {
	return int(toInt64(u["status"]))
}
