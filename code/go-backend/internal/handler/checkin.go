// Package handler · 打卡 / 每日签到 / 美食手账。
package handler

import (
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

var reMonth = regexp.MustCompile(`^\d{4}-\d{2}$`)

// CheckinHandler 打卡与签到
type CheckinHandler struct {
	checkin *service.CheckinService
	signin  *service.SigninService
}

// NewCheckinHandler 构造
func NewCheckinHandler(checkin *service.CheckinService, signin *service.SigninService) *CheckinHandler {
	return &CheckinHandler{checkin: checkin, signin: signin}
}

// Create POST /api/checkin
func (h *CheckinHandler) Create(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	optInt := func(key string) *int64 {
		if f, ok := parseNumberValue(b[key]); ok && f != 0 {
			v := int64(f)
			return &v
		}
		return nil
	}
	in := service.CheckinInput{
		CanteenID: optInt("canteenId"),
		StationID: optInt("stationId"),
		DishID:    optInt("dishId"),
	}
	if in.CanteenID == nil && in.StationID == nil && in.DishID == nil {
		response.Fail(w, response.Invalid("请指定要打卡的食堂、档口或菜品"))
		return
	}
	visibility := 1
	if v, exists := b["visibility"]; exists {
		f, _ := parseNumberValue(v)
		visibility = int(f)
	}
	if visibility != 1 && visibility != 2 && visibility != 3 {
		response.Fail(w, response.Invalid("visibility 需为 1 公开 / 2 仅自己 / 3 匿名"))
		return
	}
	in.Visibility = visibility
	if s, ok := b["note"].(string); ok {
		in.Note = truncateRune(strings.TrimSpace(s), 200)
	}
	if arr, ok := b["photos"].([]interface{}); ok {
		in.Photos = make([]string, 0, len(arr))
		for _, it := range arr {
			s, ok := it.(string)
			if !ok || s == "" || len(s) > 255 {
				response.Fail(w, response.Invalid("photos 需为图片 objectKey 数组"))
				return
			}
			in.Photos = append(in.Photos, s)
		}
	}
	if len(in.Photos) > 9 {
		response.Fail(w, response.Invalid("图片最多 9 张"))
		return
	}
	if arr, ok := b["dishIds"].([]interface{}); ok {
		in.DishIDs = make([]int64, 0, len(arr))
		for _, it := range arr {
			if f, ok := parseNumberValue(it); ok && isInteger(f) && f > 0 {
				in.DishIDs = append(in.DishIDs, int64(f))
			}
		}
	}
	in.Again = truthy(b["again"])

	uid := toInt64(u["id"])
	if in.Again {
		// Node 的 append 分支直接用 body.canteenId（不解析档口/菜品入口），缺失按 0 查询 → 404
		var canteenID int64
		if in.CanteenID != nil {
			canteenID = *in.CanteenID
		}
		data, err := h.checkin.Append(r.Context(), uid, canteenID, in.DishIDs, in.Photos, in.Note)
		if err != nil {
			response.Fail(w, err)
			return
		}
		response.OK(w, data)
		return
	}
	data, err := h.checkin.Create(uid, in)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// List GET /api/checkin
func (h *CheckinHandler) List(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	q := r.URL.Query()
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 10)
	if size > 50 {
		size = 50
	}
	var canteenID *int64
	if q.Has("canteenId") {
		f, ok := parseNumber(q.Get("canteenId"))
		if !ok || !isInteger(f) || f <= 0 {
			response.Fail(w, response.Invalid("canteenId 需为正整数"))
			return
		}
		v := int64(f)
		canteenID = &v
	}
	data, err := h.checkin.List(toInt64(u["id"]), canteenID, page, size)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Calendar GET /api/checkin/calendar?month=YYYY-MM
func (h *CheckinHandler) Calendar(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	month := r.URL.Query().Get("month")
	if !reMonth.MatchString(month) {
		response.Fail(w, response.Invalid("month 需为 YYYY-MM 格式"))
		return
	}
	data, err := h.checkin.Calendar(toInt64(u["id"]), month)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Stats GET /api/checkin/stats
func (h *CheckinHandler) Stats(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.checkin.Stats(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Detail GET /api/checkin/{id}
func (h *CheckinHandler) Detail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("打卡 ID 不合法"))
		return
	}
	data, serr := h.checkin.Get(id, viewerID(r))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Delete DELETE /api/checkin/{id}
func (h *CheckinHandler) Delete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.checkin.Delete(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// SigninStatus GET /api/signin/status
func (h *CheckinHandler) SigninStatus(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.signin.Status(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Signin POST /api/signin
func (h *CheckinHandler) Signin(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.signin.Sign(r.Context(), toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// JournalHandler 手账
type JournalHandler struct {
	svc *service.JournalService
}

// NewJournalHandler 构造
func NewJournalHandler(svc *service.JournalService) *JournalHandler {
	return &JournalHandler{svc: svc}
}

// Create POST /api/journal
func (h *JournalHandler) Create(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, err := h.svc.Create(toInt64(u["id"]), b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// List GET /api/journal
func (h *JournalHandler) List(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.List(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Get GET /api/journal/{id}
func (h *JournalHandler) Get(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("手账 ID 不合法"))
		return
	}
	data, serr := h.svc.Get(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Update PUT /api/journal/{id}
func (h *JournalHandler) Update(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("手账 ID 不合法"))
		return
	}
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.Update(toInt64(u["id"]), id, b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Delete DELETE /api/journal/{id}
func (h *JournalHandler) Delete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("手账 ID 不合法"))
		return
	}
	if err := h.svc.Remove(toInt64(u["id"]), id); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}
