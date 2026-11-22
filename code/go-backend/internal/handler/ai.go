// Package handler · AI 助手。
package handler

import (
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// AIHandler AI 助手接口
type AIHandler struct {
	svc *service.AIService
}

// NewAIHandler 构造
func NewAIHandler(svc *service.AIService) *AIHandler {
	return &AIHandler{svc: svc}
}

// Models GET /api/ai/models
func (h *AIHandler) Models(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.ListModels(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// TestModel POST /api/ai/models/test
func (h *AIHandler) TestModel(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.TestUserModel(toInt64(u["id"]), b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// AddModel POST /api/ai/models
func (h *AIHandler) AddModel(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.AddModel(toInt64(u["id"]), b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// UpdateModel PUT /api/ai/models/{id}
func (h *AIHandler) UpdateModel(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	var b map[string]interface{}
	if derr := decodeJSON(r, &b); derr != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.UpdateModel(toInt64(u["id"]), id, b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// DeleteModel DELETE /api/ai/models/{id}
func (h *AIHandler) DeleteModel(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	if serr := h.svc.DeleteModel(toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

// SelectModel PUT /api/ai/models/{id}/select
func (h *AIHandler) SelectModel(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	if serr := h.svc.SelectModel(toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

// SelectPlatform PUT /api/ai/platform-models/{id}/select
func (h *AIHandler) SelectPlatform(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.SelectPlatformModel(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// DeletePlatform DELETE /api/ai/platform-models/{id}
func (h *AIHandler) DeletePlatform(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	if serr := h.svc.RemovePlatformModel(toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

// Providers GET /api/ai/providers
func (h *AIHandler) Providers(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.ListProviders()
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Ask POST /api/ai/ask
func (h *AIHandler) Ask(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.svc.Ask(r.Context(), toInt64(u["id"]), strOrEmpty(b["question"]))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// History GET /api/ai/history
func (h *AIHandler) History(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.History(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// DeleteHistoryItem DELETE /api/ai/history/{id}
func (h *AIHandler) DeleteHistoryItem(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.svc.DeleteHistoryItem(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// ClearHistory DELETE /api/ai/history
func (h *AIHandler) ClearHistory(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.ClearHistory(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}
