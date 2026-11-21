// Package handler · 收藏 / 分组 / 点位提交 / 举报 / 隐私设置。
package handler

import (
	"math"
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

// UserDataHandler 用户数据接口
type UserDataHandler struct {
	svc *service.UserDataService
	db  *store.DB
}

// NewUserDataHandler 构造
func NewUserDataHandler(svc *service.UserDataService, db *store.DB) *UserDataHandler {
	return &UserDataHandler{svc: svc, db: db}
}

// SetFavorite POST /api/favorites
func (h *UserDataHandler) SetFavorite(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	st, _ := parseNumberValue(b["subjectType"])
	si, _ := parseNumberValue(b["subjectId"])
	var listType, groupID *float64
	if v, exists := b["listType"]; exists && v != nil {
		if f, ok := parseNumberValue(v); ok {
			listType = &f
		} else {
			// Node 的 Number() 为 NaN → 取值域校验失败
			nan := math.NaN()
			listType = &nan
		}
	}
	if v, exists := b["groupId"]; exists && v != nil {
		if f, ok := parseNumberValue(v); ok {
			groupID = &f
		}
	}
	data, err := h.svc.SetFavorite(toInt64(u["id"]), st, si, listType, groupID)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Status GET /api/favorites/status?targetType=&targetId=
func (h *UserDataHandler) Status(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	q := r.URL.Query()
	data, err := h.svc.FavoriteStatus(toInt64(u["id"]), q.Get("targetType"), q.Get("targetId"))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Unset DELETE /api/favorites/{targetType}/{targetId}
func (h *UserDataHandler) Unset(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.UnsetFavorite(toInt64(u["id"]), r.PathValue("targetType"), r.PathValue("targetId"))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Mine GET /api/favorites（与 /api/me/favorites 同实现）
func (h *UserDataHandler) Mine(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	q := r.URL.Query()
	data, err := h.svc.MyFavorites(toInt64(u["id"]), q.Get("listType"), q.Get("groupId"))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Groups GET /api/me/favorite-groups
func (h *UserDataHandler) Groups(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.ListFavoriteGroups(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CreateGroup POST /api/me/favorite-groups
func (h *UserDataHandler) CreateGroup(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	data, err := h.svc.CreateFavoriteGroup(toInt64(u["id"]), strOrEmpty(b["name"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// RenameGroup PUT /api/me/favorite-groups/{id}
func (h *UserDataHandler) RenameGroup(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("分组 ID 不合法"))
		return
	}
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	data, serr := h.svc.RenameFavoriteGroup(toInt64(u["id"]), id, strOrEmpty(b["name"]))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// DeleteGroup DELETE /api/me/favorite-groups/{id}
func (h *UserDataHandler) DeleteGroup(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("分组 ID 不合法"))
		return
	}
	data, serr := h.svc.DeleteFavoriteGroup(r.Context(), toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// PointSubmit POST /api/points-submit
func (h *UserDataHandler) PointSubmit(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, err := h.svc.CreatePointSubmit(toInt64(u["id"]), b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// MyPointSubmits GET /api/me/point-submits
func (h *UserDataHandler) MyPointSubmits(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	q := r.URL.Query()
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 10)
	if size > 50 {
		size = 50
	}
	data, err := h.svc.MyPointSubmits(toInt64(u["id"]), page, size)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// MyReports GET /api/me/reports
func (h *UserDataHandler) MyReports(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	q := r.URL.Query()
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 10)
	if size > 50 {
		size = 50
	}
	data, err := h.svc.MyReports(toInt64(u["id"]), page, size)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Report POST /api/reports
func (h *UserDataHandler) Report(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	input := map[string]interface{}{
		"subjectType": numValue(b["subjectType"]),
		"subjectId":   numValue(b["subjectId"]),
		"reason":      numValue(b["reason"]),
		"detail":      b["detail"],
	}
	if err := h.svc.CreateReport(toInt64(u["id"]), input); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// GetPrivacy GET /api/me/privacy
func (h *UserDataHandler) GetPrivacy(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	response.OK(w, service.GetPrivacy(h.db, toInt64(u["id"])))
}

// UpdatePrivacy PUT /api/me/privacy
func (h *UserDataHandler) UpdatePrivacy(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, err := service.UpdatePrivacy(h.db, toInt64(u["id"]), b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ExportData GET /api/me/export?scope=all
func (h *UserDataHandler) ExportData(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := service.ExportData(h.db, toInt64(u["id"]), r.URL.Query().Get("scope"))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteData DELETE /api/me/data
func (h *UserDataHandler) DeleteData(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, err := service.DeleteData(h.db, toInt64(u["id"]), b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ProfileVisibility PUT /api/me/profile-visibility
func (h *UserDataHandler) ProfileVisibility(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	mapping := map[string]string{
		"showReviews":  "show_reviews",
		"showCheckins": "show_checkins",
		"showPosts":    "show_posts",
	}
	input := map[string]interface{}{}
	for from, to := range mapping {
		if v, exists := b[from]; exists {
			input[to] = v
		}
	}
	if len(input) == 0 {
		response.Fail(w, response.Invalid("请至少提交一个板块的公开设置"))
		return
	}
	saved, err := service.UpdatePrivacy(h.db, toInt64(u["id"]), input)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, map[string]interface{}{
		"show_reviews":  store.ToInt(saved["show_reviews"]) == 1,
		"show_checkins": store.ToInt(saved["show_checkins"]) == 1,
		"show_posts":    store.ToInt(saved["show_posts"]) == 1,
	})
}

// Notifications GET /api/notifications
func (h *UserDataHandler) Notifications(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := service.ListNotifications(h.db, toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// NotificationsReadAll POST /api/notifications/read
func (h *UserDataHandler) NotificationsReadAll(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	if err := service.MarkAllNotificationsRead(h.db, toInt64(u["id"])); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// NotificationRead POST /api/notifications/{id}/read
func (h *UserDataHandler) NotificationRead(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	if serr := service.MarkNotificationRead(h.db, toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

/* ---------------- 小工具 ---------------- */

func strOrEmpty(v interface{}) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

// numValue 与 Node 的 Number(v) 对齐：缺省 → NaN（服务层校验会拒绝）
func numValue(v interface{}) interface{} {
	if f, ok := parseNumberValue(v); ok {
		return f
	}
	return 0
}
