// Package handler · 宠物养成。
package handler

import (
	"net/http"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// PetHandler 宠物接口
type PetHandler struct {
	svc *service.PetService
}

// NewPetHandler 构造
func NewPetHandler(svc *service.PetService) *PetHandler {
	return &PetHandler{svc: svc}
}

// State GET /api/me/pet
func (h *PetHandler) State(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.State(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Feed POST /api/me/pet/feed
func (h *PetHandler) Feed(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.Feed(r.Context(), toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Dress POST /api/me/pet/dress
func (h *PetHandler) Dress(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	dressID := strOrEmpty(b["dress_id"])
	if dressID == "" {
		response.Fail(w, response.Invalid("缺少装扮 ID"))
		return
	}
	data, err := h.svc.WearDress(r.Context(), toInt64(u["id"]), dressID)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Rename PUT /api/me/pet/name
func (h *PetHandler) Rename(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	data, err := h.svc.Rename(toInt64(u["id"]), strOrEmpty(b["name"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Community GET /api/pet/community
func (h *PetHandler) Community(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.Community(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}
