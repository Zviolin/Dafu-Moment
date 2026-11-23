// Package handler · 口味画像。
package handler

import (
	"net/http"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// TasteHandler 口味画像接口
type TasteHandler struct {
	svc *service.TasteService
}

// NewTasteHandler 构造
func NewTasteHandler(svc *service.TasteService) *TasteHandler {
	return &TasteHandler{svc: svc}
}

// Get GET /api/me/taste-profile
func (h *TasteHandler) Get(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.GetProfile(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Refresh POST /api/me/taste-profile/refresh
func (h *TasteHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.RefreshProfile(toInt64(u["id"]), b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Delete DELETE /api/me/taste-profile
func (h *TasteHandler) Delete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.DeleteProfile(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}
