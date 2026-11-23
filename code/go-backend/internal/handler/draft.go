// Package handler · 草稿箱。
package handler

import (
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// DraftHandler 草稿箱接口
type DraftHandler struct {
	svc *service.DraftService
}

// NewDraftHandler 构造
func NewDraftHandler(svc *service.DraftService) *DraftHandler {
	return &DraftHandler{svc: svc}
}

// List GET /api/me/drafts
func (h *DraftHandler) List(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.List(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Get GET /api/me/drafts/{id}
func (h *DraftHandler) Get(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.Get(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Create POST /api/me/drafts
func (h *DraftHandler) Create(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.Create(toInt64(u["id"]), b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Update PUT /api/me/drafts/{id}
func (h *DraftHandler) Update(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	var b map[string]interface{}
	if derr := decodeJSON(r, &b); derr != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.Update(toInt64(u["id"]), id, b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Delete DELETE /api/me/drafts/{id}
func (h *DraftHandler) Delete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.Remove(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}
