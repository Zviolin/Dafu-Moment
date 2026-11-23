// Package handler · 窗口负责人（概览 / 公告 / 公开回应评价）。
package handler

import (
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

// ManagerHandler 窗口负责人接口
type ManagerHandler struct {
	db *store.DB
}

// NewManagerHandler 构造
func NewManagerHandler(db *store.DB) *ManagerHandler {
	return &ManagerHandler{db: db}
}

// Summary GET /api/manager/stations/{id}/summary
func (h *ManagerHandler) Summary(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("窗口 id 不合法"))
		return
	}
	if serr := service.AssertManager(h.db, toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	data, serr := service.StationSummary(h.db, id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// CreatePost POST /api/manager/stations/{id}/posts
func (h *ManagerHandler) CreatePost(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("窗口 id 不合法"))
		return
	}
	var b map[string]interface{}
	if derr := decodeJSON(r, &b); derr != nil {
		b = map[string]interface{}{}
	}
	if serr := service.CreateStationPost(h.db, toInt64(u["id"]), id, b); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

// ReplyReview POST /api/reviews/{id}/reply
func (h *ManagerHandler) ReplyReview(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("评价 id 不合法"))
		return
	}
	var b map[string]interface{}
	if derr := decodeJSON(r, &b); derr != nil {
		b = map[string]interface{}{}
	}
	if serr := service.ReplyReview(h.db, toInt64(u["id"]), id, strOrEmpty(b["content"])); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}
