// Package handler · 管理后台（role=1）：审核 / 内容维护 / 用户治理 / 敏感词 / 看板。
package handler

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

// AdminHandler 管理后台接口
type AdminHandler struct {
	db      *store.DB
	admin   *service.AdminService
	dims    *service.DimensionService
	ai      *service.AIService
	auth    *service.AuthService
	sticker *service.StickerService
}

// NewAdminHandler 构造
func NewAdminHandler(db *store.DB, admin *service.AdminService, dims *service.DimensionService,
	ai *service.AIService, auth *service.AuthService, sticker *service.StickerService) *AdminHandler {
	return &AdminHandler{db: db, admin: admin, dims: dims, ai: ai, auth: auth, sticker: sticker}
}

func adminID(r *http.Request) int64 {
	u := middleware.FromContext(r.Context())
	return toInt64(u["id"])
}

func pathID(r *http.Request) int64 {
	n, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

func bodyMap(r *http.Request) map[string]interface{} {
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	return b
}

func fail(w http.ResponseWriter, err error) {
	if err != nil {
		response.Fail(w, err)
	}
}

/* ---------------- 推送 / 贴纸 ---------------- */

// PushRun POST /api/admin/push/run
func (h *AdminHandler) PushRun(w http.ResponseWriter, r *http.Request) {
	kind := strOrEmpty(bodyMap(r)["kind"])
	if kind == "" {
		kind = "both"
	}
	data, err := service.PushRunOnce(h.db, kind)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// StickerSync POST /api/admin/stickers/sync
func (h *AdminHandler) StickerSync(w http.ResponseWriter, r *http.Request) {
	data, err := h.sticker.SyncDishStickers(r.Context())
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

/* ---------------- 审核 / 点位提交 ---------------- */

// AuditPending GET /api/admin/audit/pending
func (h *AdminHandler) AuditPending(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.AuditList(pageInt(r.URL.Query().Get("page"), 1))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// AuditHandle POST /api/admin/audit/{reviewId}
func (h *AdminHandler) AuditHandle(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("reviewId"), 10, 64)
	data, err := h.admin.AuditHandle(id, bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// PointSubmits GET /api/admin/point-submits
func (h *AdminHandler) PointSubmits(w http.ResponseWriter, r *http.Request) {
	status := 0
	if v := r.URL.Query().Get("status"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			status = n
		}
	}
	data, err := h.admin.PointSubmitList(status, pageInt(r.URL.Query().Get("page"), 0), pageInt(r.URL.Query().Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// PointApprove POST /api/admin/point-submits/{id}/approve
func (h *AdminHandler) PointApprove(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.PointSubmitApprove(r.Context(), adminID(r), pathID(r), bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// PointReject POST /api/admin/point-submits/{id}/reject
func (h *AdminHandler) PointReject(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.PointSubmitReject(r.Context(), adminID(r), pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- 点位 / 档口 / 菜品 ---------------- */

// Canteens GET /api/admin/canteens
func (h *AdminHandler) Canteens(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query("SELECT * FROM canteen ORDER BY id")
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, service.DecodeJSONRows(rows, "tags"))
}

// CreateCanteen POST /api/admin/canteens
func (h *AdminHandler) CreateCanteen(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.CreateCanteen(adminID(r), bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateCanteen PUT /api/admin/canteens/{id}
func (h *AdminHandler) UpdateCanteen(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.UpdateCanteen(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteCanteen DELETE /api/admin/canteens/{id}
func (h *AdminHandler) DeleteCanteen(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.DeleteCanteen(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// CanteenStatus PUT /api/admin/canteens/{id}/status
func (h *AdminHandler) CanteenStatus(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.SetCanteenStatus(pathID(r), bodyMap(r)["enabled"]); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// CanteenPosition PUT /api/admin/canteens/{id}/position
func (h *AdminHandler) CanteenPosition(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.SetCanteenPosition(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// Stations GET /api/admin/stations
func (h *AdminHandler) Stations(w http.ResponseWriter, r *http.Request) {
	rows, err := h.db.Query(
		"SELECT s.*, c.name AS canteen_name, u.nickname AS manager_name\n" +
			" FROM station s JOIN canteen c ON c.id = s.canteen_id\n" +
			" LEFT JOIN `user` u ON u.id = s.manager_user_id ORDER BY s.id")
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, rows)
}

// CreateStation POST /api/admin/stations
func (h *AdminHandler) CreateStation(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.CreateStation(bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateStation PUT /api/admin/stations/{id}
func (h *AdminHandler) UpdateStation(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.UpdateStation(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteStation DELETE /api/admin/stations/{id}
func (h *AdminHandler) DeleteStation(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.DeleteStation(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// StationStatus PUT /api/admin/stations/{id}/status
func (h *AdminHandler) StationStatus(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.SetStationStatus(pathID(r), bodyMap(r)["status"]); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// StationManager PUT /api/admin/stations/{id}/manager
func (h *AdminHandler) StationManager(w http.ResponseWriter, r *http.Request) {
	b := bodyMap(r)
	var uid int64
	switch v := b["userId"].(type) {
	case float64:
		uid = int64(v)
	case string:
		if n, err := strconv.ParseInt(strings.TrimSpace(v), 10, 64); err == nil {
			uid = n
		}
	}
	if err := h.admin.SetStationManager(pathID(r), uid); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// Dishes GET /api/admin/dishes
func (h *AdminHandler) Dishes(w http.ResponseWriter, r *http.Request) {
	kw := "%" + r.URL.Query().Get("q") + "%"
	rows, err := h.db.Query(
		"SELECT d.*, s.name AS station_name FROM dish d JOIN station s ON s.id = d.station_id\n"+
			" WHERE d.name LIKE ? ORDER BY d.id DESC LIMIT 200", kw)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, rows)
}

// CreateDish POST /api/admin/dishes
func (h *AdminHandler) CreateDish(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.CreateDish(bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateDish PUT /api/admin/dishes/{id}
func (h *AdminHandler) UpdateDish(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.UpdateDish(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteDish DELETE /api/admin/dishes/{id}
func (h *AdminHandler) DeleteDish(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.DeleteDish(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DishStatus PUT /api/admin/dishes/{id}/status
func (h *AdminHandler) DishStatus(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.SetDishStatus(pathID(r), bodyMap(r)["status"]); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- 维度 ---------------- */

// Dimensions GET /api/admin/dimensions
func (h *AdminHandler) Dimensions(w http.ResponseWriter, r *http.Request) {
	data, err := h.dims.All()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CreateDimension POST /api/admin/dimensions
func (h *AdminHandler) CreateDimension(w http.ResponseWriter, r *http.Request) {
	data, err := h.dims.CreateDimension(bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateDimension PUT /api/admin/dimensions/{id}
func (h *AdminHandler) UpdateDimension(w http.ResponseWriter, r *http.Request) {
	if err := h.dims.UpdateDimension(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteDimension DELETE /api/admin/dimensions/{id}
func (h *AdminHandler) DeleteDimension(w http.ResponseWriter, r *http.Request) {
	if err := h.dims.DeleteDimension(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- 筛选分组 / 关键词 / 档位 ---------------- */

// FilterGroups GET /api/admin/filter-groups
func (h *AdminHandler) FilterGroups(w http.ResponseWriter, r *http.Request) {
	response.OK(w, service.AllFilterGroups(h.db))
}

// CreateFilterGroup POST /api/admin/filter-groups
func (h *AdminHandler) CreateFilterGroup(w http.ResponseWriter, r *http.Request) {
	data, err := service.CreateFilterGroup(h.db, bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateFilterGroup PUT /api/admin/filter-groups/{id}
func (h *AdminHandler) UpdateFilterGroup(w http.ResponseWriter, r *http.Request) {
	if err := service.UpdateFilterGroup(h.db, pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteFilterGroup DELETE /api/admin/filter-groups/{id}
func (h *AdminHandler) DeleteFilterGroup(w http.ResponseWriter, r *http.Request) {
	if err := service.DeleteFilterGroup(h.db, pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// FilterOptionsAdmin GET /api/admin/filter-options
func (h *AdminHandler) FilterOptionsAdmin(w http.ResponseWriter, r *http.Request) {
	data, err := service.AllFilterOptions(h.db)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CreateFilterOption POST /api/admin/filter-options
func (h *AdminHandler) CreateFilterOption(w http.ResponseWriter, r *http.Request) {
	data, err := service.CreateFilterOption(h.db, bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateFilterOption PUT /api/admin/filter-options/{id}
func (h *AdminHandler) UpdateFilterOption(w http.ResponseWriter, r *http.Request) {
	if err := service.UpdateFilterOption(h.db, pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteFilterOption DELETE /api/admin/filter-options/{id}
func (h *AdminHandler) DeleteFilterOption(w http.ResponseWriter, r *http.Request) {
	if err := service.DeleteFilterOption(h.db, pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// FilterPresets GET /api/admin/filter-presets
func (h *AdminHandler) FilterPresets(w http.ResponseWriter, r *http.Request) {
	response.OK(w, service.AllFilterPresets(h.db))
}

// CreateFilterPreset POST /api/admin/filter-presets
func (h *AdminHandler) CreateFilterPreset(w http.ResponseWriter, r *http.Request) {
	data, err := service.CreateFilterPreset(h.db, bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateFilterPreset PUT /api/admin/filter-presets/{id}
func (h *AdminHandler) UpdateFilterPreset(w http.ResponseWriter, r *http.Request) {
	if err := service.UpdateFilterPreset(h.db, pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteFilterPreset DELETE /api/admin/filter-presets/{id}
func (h *AdminHandler) DeleteFilterPreset(w http.ResponseWriter, r *http.Request) {
	if err := service.DeleteFilterPreset(h.db, pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- AI 供应商 / 平台模型 ---------------- */

// AIProviders GET /api/admin/ai-providers
func (h *AdminHandler) AIProviders(w http.ResponseWriter, r *http.Request) {
	data, err := h.ai.AdminListProviders()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// SaveAIProvider POST|PUT /api/admin/ai-providers
func (h *AdminHandler) SaveAIProvider(w http.ResponseWriter, r *http.Request) {
	b := bodyMap(r)
	if id, err := strconv.ParseInt(r.PathValue("id"), 10, 64); err == nil && id > 0 {
		b["id"] = id
	}
	data, err := h.ai.AdminSaveProvider(b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteAIProvider DELETE /api/admin/ai-providers/{id}
func (h *AdminHandler) DeleteAIProvider(w http.ResponseWriter, r *http.Request) {
	if err := h.ai.AdminDeleteProvider(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// PlatformModels GET /api/admin/platform-models
func (h *AdminHandler) PlatformModels(w http.ResponseWriter, r *http.Request) {
	data, err := h.ai.AdminListPlatform()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// TestPlatformModel POST /api/admin/platform-models/test
func (h *AdminHandler) TestPlatformModel(w http.ResponseWriter, r *http.Request) {
	data, err := h.ai.TestPlatformModel(bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// SavePlatformModel POST|PUT /api/admin/platform-models
func (h *AdminHandler) SavePlatformModel(w http.ResponseWriter, r *http.Request) {
	b := bodyMap(r)
	if id, err := strconv.ParseInt(r.PathValue("id"), 10, 64); err == nil && id > 0 {
		b["id"] = id
	}
	data, err := h.ai.AdminSavePlatform(b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeletePlatformModel DELETE /api/admin/platform-models/{id}
func (h *AdminHandler) DeletePlatformModel(w http.ResponseWriter, r *http.Request) {
	if err := h.ai.AdminDeletePlatform(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- 举报 / 用户 ---------------- */

// Reports GET /api/admin/reports
func (h *AdminHandler) Reports(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	if status == "" {
		status = "open"
	}
	data, err := h.admin.ReportList(status, pageInt(r.URL.Query().Get("page"), 0), pageInt(r.URL.Query().Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// HandleReport POST /api/admin/reports/{id}/handle
func (h *AdminHandler) HandleReport(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.HandleReport(adminID(r), pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// Users GET /api/admin/users
func (h *AdminHandler) Users(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.UserList(r.URL.Query().Get("q"))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UserStatus POST /api/admin/users/{id}/status
func (h *AdminHandler) UserStatus(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.SetUserStatus(pathID(r), bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// UserContent GET /api/admin/users/{id}/content
func (h *AdminHandler) UserContent(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.UserContent(pathID(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

/* ---------------- 社区内容 ---------------- */

// CommunityPosts GET /api/admin/community/posts
func (h *AdminHandler) CommunityPosts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	data, err := h.admin.CommunityPostList(q.Get("q"), pageInt(q.Get("page"), 1), pageInt(q.Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteCommunityPost DELETE /api/admin/community/posts/{id}
func (h *AdminHandler) DeleteCommunityPost(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.CommunityPostDelete(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// ReviewsAdmin GET /api/admin/reviews
func (h *AdminHandler) ReviewsAdmin(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	data, err := h.admin.ReviewAdminList(q.Get("q"), q.Get("status"), pageInt(q.Get("page"), 1), pageInt(q.Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteReviewAdmin DELETE /api/admin/reviews/{id}
func (h *AdminHandler) DeleteReviewAdmin(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.ReviewAdminDelete(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// Checkins GET /api/admin/checkins
func (h *AdminHandler) Checkins(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	data, err := h.admin.CheckinAdminList(q.Get("q"), pageInt(q.Get("page"), 1), pageInt(q.Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteCheckinAdmin DELETE /api/admin/checkins/{id}
func (h *AdminHandler) DeleteCheckinAdmin(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.CheckinAdminDelete(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

/* ---------------- SSO 账号 ---------------- */

// FZUAccounts GET /api/admin/fzu-accounts
func (h *AdminHandler) FZUAccounts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	keyword := q.Get("keyword")
	if keyword == "" {
		keyword = q.Get("q")
	}
	data, err := h.auth.ListFZUAccounts(keyword, pageInt(q.Get("page"), 1), pageInt(q.Get("size"), 20))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ResetFZUPassword PUT /api/admin/fzu-accounts/{uid}/password
func (h *AdminHandler) ResetFZUPassword(w http.ResponseWriter, r *http.Request) {
	data, err := h.auth.ResetFZUPassword(r.PathValue("uid"), bodyMap(r)["newPassword"])
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

/* ---------------- 敏感词 / 看板 / 公告 / 运维 ---------------- */

// Words GET /api/admin/words
func (h *AdminHandler) Words(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.WordList()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// AddWord POST /api/admin/words
func (h *AdminHandler) AddWord(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.WordAdd(bodyMap(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// DeleteWord DELETE /api/admin/words/{id}
func (h *AdminHandler) DeleteWord(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.WordDelete(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// Dashboard GET /api/admin/dashboard
func (h *AdminHandler) Dashboard(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.Dashboard()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Posts GET /api/admin/posts
func (h *AdminHandler) Posts(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.PostList()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CreatePost POST /api/admin/posts
func (h *AdminHandler) CreatePost(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.PostCreate(adminID(r), bodyMap(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeletePost DELETE /api/admin/posts/{id}
func (h *AdminHandler) DeletePost(w http.ResponseWriter, r *http.Request) {
	if err := h.admin.PostDelete(pathID(r)); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// MaintenanceRecalc POST /api/admin/maintenance/recalc
func (h *AdminHandler) MaintenanceRecalc(w http.ResponseWriter, r *http.Request) {
	data, err := h.admin.MaintenanceRecalc()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}
