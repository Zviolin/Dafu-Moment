// Package handler · 图片上传 / 贴图库 / 手账背景。
package handler

import (
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// UploadHandler 上传与贴纸
type UploadHandler struct {
	media   *service.MediaService
	sticker *service.StickerService
	journal *service.JournalService
	cfg     uploadCfg
}

type uploadCfg struct {
	maxBytes int64
}

// NewUploadHandler 构造
func NewUploadHandler(media *service.MediaService, sticker *service.StickerService, journal *service.JournalService, maxBytes int64) *UploadHandler {
	return &UploadHandler{media: media, sticker: sticker, journal: journal, cfg: uploadCfg{maxBytes: maxBytes}}
}

// readFile 读取 multipart 文件（上限与 Node 的 multer limits.fileSize 一致）
func (h *UploadHandler) readFile(w http.ResponseWriter, r *http.Request, field string) ([]byte, error) {
	r.Body = http.MaxBytesReader(w, r.Body, h.cfg.maxBytes+1024*1024)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return nil, response.ImageTooLarge()
		}
		return nil, response.Invalid("缺少文件")
	}
	f, _, err := r.FormFile(field)
	if err != nil {
		return nil, response.Invalid("缺少文件")
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, h.cfg.maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > h.cfg.maxBytes {
		return nil, response.ImageTooLarge()
	}
	return data, nil
}

// Upload POST /api/uploads
func (h *UploadHandler) Upload(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.readFile(w, r, "file")
	if err != nil {
		response.Fail(w, err)
		return
	}
	scene := "review"
	if r.FormValue("scene") == "cover" {
		scene = "cover"
	}
	out, serr := h.media.UploadImage(r.Context(), data, toInt64(u["id"]), scene)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, out)
}

// StickerExtract POST /api/stickers/extract
func (h *UploadHandler) StickerExtract(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.readFile(w, r, "image")
	if err != nil {
		response.Fail(w, err)
		return
	}
	out, serr := h.sticker.ExtractAndSave(r.Context(), data, toInt64(u["id"]), "", 0, "")
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, out)
}

// StickerList GET /api/stickers
func (h *UploadHandler) StickerList(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.sticker.ListUser(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// StickerDelete DELETE /api/stickers/{id}
func (h *UploadHandler) StickerDelete(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	if serr := h.sticker.DeleteItem(r.Context(), toInt64(u["id"]), id); serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, nil)
}

// JournalBG POST /api/journal/bg
func (h *UploadHandler) JournalBG(w http.ResponseWriter, r *http.Request) {
	data, err := h.readFile(w, r, "image")
	if err != nil {
		response.Fail(w, err)
		return
	}
	out, serr := h.journal.SaveBG(r.Context(), data)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, out)
}
