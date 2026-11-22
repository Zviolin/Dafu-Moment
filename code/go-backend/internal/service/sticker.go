// Package service · 个人贴图库（对应 Node 版 sticker.service.js）。
// 自动抠图走 matting 微服务（rembg），产物入 MinIO；内置贴纸为负数 id 的虚拟条目。
package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

const stickerAssetVer = "r73"

// BuiltinSticker 内置贴纸
type BuiltinSticker struct {
	ID        int
	Name      string
	ObjectKey string
	Source    int
}

// BuiltinStickers 内置公共贴纸（负数 id 与库内自增 id 隔离）
var BuiltinStickers = func() []BuiltinSticker {
	out := make([]BuiltinSticker, 0, 7)
	for i := 0; i < 7; i++ {
		out = append(out, BuiltinSticker{
			ID: -1 - i, Name: fmt.Sprintf("内置贴纸 %d", i+1),
			ObjectKey: fmt.Sprintf("__builtin__/food-0%d.png", i+2), Source: 2,
		})
	}
	return out
}()

// StickerService 贴图库
type StickerService struct {
	db    *store.DB
	minio *store.MinIO
	cfg   *config.Config
}

// NewStickerService 构造
func NewStickerService(db *store.DB, m *store.MinIO, cfg *config.Config) *StickerService {
	return &StickerService{db: db, minio: m, cfg: cfg}
}

// StickerURL 贴纸对象键 → 可访问 URL
func StickerURL(objectKey string) string {
	key := objectKey
	if strings.HasPrefix(key, "preset:") {
		return "/assets/food-stickers/preset-" + strings.TrimPrefix(key, "preset:") + ".png?v=" + stickerAssetVer
	}
	if strings.HasPrefix(key, "__builtin__/") {
		parts := strings.Split(key, "/")
		return "/assets/food-stickers/" + parts[len(parts)-1] + "?v=" + stickerAssetVer
	}
	return "/img/" + key
}

// mattingExtract 调抠图微服务：原图字节 → 透明底贴纸 PNG
func (s *StickerService) mattingExtract(ctx context.Context, buf []byte) ([]byte, bool, error) {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, err := w.CreateFormFile("file", "img.png")
	if err != nil {
		return nil, false, err
	}
	if _, err := part.Write(buf); err != nil {
		return nil, false, err
	}
	_ = w.Close()

	client := &http.Client{Timeout: time.Duration(s.cfg.Matting.TimeoutMS) * time.Millisecond}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(s.cfg.Matting.URL, "/")+"/extract", &body)
	if err != nil {
		return nil, false, err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := client.Do(req)
	if err != nil {
		return nil, false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 422 {
		return nil, true, fmt.Errorf("matting: no valid subject")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, false, fmt.Errorf("matting HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(resp.Body)
	return data, false, err
}

// ExtractAndSave 抠图并入库
func (s *StickerService) ExtractAndSave(ctx context.Context, buf []byte, userID int64, name string, source int, fixedKey string) (map[string]interface{}, error) {
	png, noSubject, err := s.mattingExtract(ctx, buf)
	if err != nil {
		if noSubject {
			return nil, response.Invalid("没能识别出足够的菜品主体，请换一张主体更大更清晰的图")
		}
		return nil, response.Unavailable("抠图服务暂不可用，请稍后再试")
	}
	if len(png) < 2000 {
		return nil, response.Invalid("没有识别出可抠的主体，请换一张清晰的菜品图")
	}
	yyyymm := time.Now().UTC().Format("200601")
	objectKey := fixedKey
	if objectKey == "" {
		objectKey = "sticker/" + yyyymm + "/" + randomUUID() + ".png"
	}
	if err := s.minio.Put(ctx, objectKey, png, "image/png"); err != nil {
		return nil, err
	}
	if name == "" {
		name = "我的贴纸"
	}
	name = truncateRunes(name, 64)
	res, err := s.db.Exec("INSERT INTO sticker (user_id, name, object_key, source) VALUES (?, ?, ?, ?)",
		userID, name, objectKey, source)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id, "object_key": objectKey, "url": "/img/" + objectKey}, nil
}

// ExtractFromObjectKey 从 MinIO 已有图片抠图入库（收藏联动；失败静默返回 nil）
func (s *StickerService) ExtractFromObjectKey(ctx context.Context, srcKey string, userID int64, name string) map[string]interface{} {
	dup, err := s.db.QueryOne(
		"SELECT id FROM sticker WHERE user_id = ? AND name = ? AND source = 1 LIMIT 1", userID, truncateRunes(name, 64))
	if err == nil && dup != nil {
		return map[string]interface{}{"id": dup["id"]}
	}
	data, err := s.minio.Get(ctx, srcKey)
	if err != nil {
		return nil
	}
	out, err := s.ExtractAndSave(ctx, data, userID, name, 1, "")
	if err != nil {
		return nil
	}
	return out
}

// ListUser 我的贴图库（个人 + 菜品公共 + 内置）
func (s *StickerService) ListUser(userID int64) ([]map[string]interface{}, error) {
	if !schema.HasTable(s.db, "sticker") {
		return []map[string]interface{}{}, nil
	}
	rows, err := s.db.Query(
		"SELECT id, name, object_key, source, created_at FROM sticker WHERE user_id = ? OR source = 3 ORDER BY id DESC LIMIT 200", userID)
	if err != nil {
		return nil, err
	}
	personal := make([]map[string]interface{}, 0, len(rows))
	public := make([]map[string]interface{}, 0)
	for _, r := range rows {
		item := map[string]interface{}{
			"id": r["id"], "name": r["name"], "object_key": r["object_key"],
			"source": r["source"], "created_at": r["created_at"],
			"url": StickerURL(asString(r["object_key"])),
		}
		if store.ToInt(r["source"]) == 3 {
			public = append(public, item)
		} else {
			personal = append(personal, item)
		}
	}
	out := append(personal, public...)
	for _, b := range BuiltinStickers {
		out = append(out, map[string]interface{}{
			"id": b.ID, "name": b.Name, "object_key": b.ObjectKey, "source": b.Source,
			"url": StickerURL(b.ObjectKey),
		})
	}
	return out, nil
}

// DeleteItem 删除个人贴纸
func (s *StickerService) DeleteItem(ctx context.Context, userID, id int64) error {
	row, err := s.db.QueryOne("SELECT id, object_key FROM sticker WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("贴纸不存在")
	}
	s.minio.Remove(ctx, asString(row["object_key"]))
	_, err = s.db.Exec("DELETE FROM sticker WHERE id = ? AND user_id = ?", id, userID)
	return err
}

// OwnSticker 贴纸归属校验（内置恒可用）
func (s *StickerService) OwnSticker(userID, id int64) (bool, error) {
	if id < 0 {
		return true, nil
	}
	row, err := s.db.QueryOne(
		"SELECT id FROM sticker WHERE id = ? AND (user_id = ? OR source = 3)", id, userID)
	if err != nil {
		return false, err
	}
	return row != nil, nil
}

// DishStickerKey 菜品公共贴纸确定性对象键
func DishStickerKey(srcKey string) string {
	sum := sha256.Sum256([]byte(srcKey))
	return "sticker/dish/" + hex.EncodeToString(sum[:])[:16] + ".png"
}

// SyncDishStickers 全量菜品贴纸同步（幂等）
func (s *StickerService) SyncDishStickers(ctx context.Context) (map[string]interface{}, error) {
	dishes, err := s.db.Query(
		"SELECT id, name, cover_object_key AS img FROM dish WHERE cover_object_key IS NOT NULL AND cover_object_key <> ''")
	if err != nil {
		return nil, err
	}
	made, skip, fail := 0, 0, 0
	for _, d := range dishes {
		img := asString(d["img"])
		if strings.HasPrefix(img, "preset:") {
			dup, err := s.db.QueryOne("SELECT id FROM sticker WHERE source = 3 AND object_key = ? LIMIT 1", img)
			if err == nil && dup != nil {
				skip++
				continue
			}
			name := asString(d["name"])
			if name == "" {
				name = "菜品贴纸"
			}
			if _, err := s.db.Exec("INSERT INTO sticker (user_id, name, object_key, source) VALUES (0, ?, ?, 3)",
				truncateRunes(name, 64), img); err == nil {
				made++
			} else {
				fail++
			}
			continue
		}
		key := DishStickerKey(img)
		dup, err := s.db.QueryOne("SELECT id FROM sticker WHERE source = 3 AND object_key = ? LIMIT 1", key)
		if err == nil && dup != nil {
			skip++
			continue
		}
		data, err := s.minio.Get(ctx, img)
		if err != nil {
			fail++
			continue
		}
		if _, err := s.ExtractAndSave(ctx, data, 0, asString(d["name"]), 3, key); err != nil {
			fail++
			continue
		}
		made++
	}
	return map[string]interface{}{
		"total": len(dishes), "made": made, "skip": skip, "fail": fail,
	}, nil
}
