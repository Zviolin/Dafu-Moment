// Package service · 图片上传（对应 Node 版 media.service.js）：
// magic number 校验 → dHash 判重 → MinIO 入库；发评绑定归属校验。
package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"strconv"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/imagehash"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// MediaService 上传服务
type MediaService struct {
	db    *store.DB
	rdb   *store.Redis
	minio *store.MinIO
	cfg   *config.Config
}

// NewMediaService 构造
func NewMediaService(db *store.DB, rdb *store.Redis, m *store.MinIO, cfg *config.Config) *MediaService {
	return &MediaService{db: db, rdb: rdb, minio: m, cfg: cfg}
}

// UploadImage 上传单图（≤5MB，白名单 jpeg/png/webp）
func (s *MediaService) UploadImage(ctx context.Context, buf []byte, userID int64, scene string) (map[string]interface{}, error) {
	typ := imagehash.Sniff(buf)
	if typ == "" {
		return nil, response.Invalid("仅支持 jpg/png/webp 图片")
	}
	if int64(len(buf)) > s.cfg.Numbers.UploadMaxBytes {
		return nil, response.Invalid("图片不能超过 5MB")
	}
	bin, hexHash, err := imagehash.DHash(buf)
	if err != nil {
		return nil, response.Invalid("仅支持 jpg/png/webp 图片")
	}
	if s.poolDup(ctx, bin) {
		return nil, response.Conflict("图片疑似搬运（与近期上传重复），请换一张实拍", nil)
	}
	ext := typ
	if typ == "jpeg" {
		ext = "jpg"
	}
	yyyymm := time.Now().UTC().Format("200601")
	objectKey := fmt.Sprintf("%s/%s/%s.%s", scene, yyyymm, randomUUID(), ext)
	contentType := "image/" + typ
	if err := s.minio.Put(ctx, objectKey, buf, contentType); err != nil {
		return nil, err
	}
	// dHash 入 Redis 池（7 天）+ 上传登记（发评绑定校验用，24h）
	day := time.Now().UTC().Format("20060102")
	poolKey := "phash:" + day
	_ = s.rdb.SAdd(ctx, poolKey, hexHash).Err()
	_ = s.rdb.Expire(ctx, poolKey, 7*24*time.Hour).Err()
	_ = s.rdb.Set(ctx, uploadKey(userID, objectKey), "1", 24*time.Hour).Err()
	return map[string]interface{}{
		"objectKey": objectKey, "url": "/img/" + objectKey, "dhashHex": hexHash,
	}, nil
}

// poolDup 与池内已有哈希比对（7 天，汉明 ≤ 阈值 → 重复）
func (s *MediaService) poolDup(ctx context.Context, bin []byte) bool {
	for d := 0; d < 7; d++ {
		day := time.Now().UTC().AddDate(0, 0, -d).Format("20060102")
		hexes, err := s.rdb.SMembers(ctx, "phash:"+day).Result()
		if err != nil {
			// Redis 降级：跳过判重
			return false
		}
		for _, ph := range hexes {
			other, err := hexDecode(ph)
			if err != nil {
				continue
			}
			if imagehash.Hamming(bin, other) <= s.cfg.Numbers.DHashHamming {
				return true
			}
		}
	}
	return false
}

func hexDecode(s string) ([]byte, error) {
	return hex.DecodeString(s)
}

// VerifyOwnership 发评绑定校验：图片必须属于本人 24h 内上传（Redis 降级时跳过校验）
func VerifyOwnership(rdb *store.Redis, userID int64, objectKeys []string) bool {
	if rdb == nil {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for _, key := range objectKeys {
		n, err := rdb.Exists(ctx, uploadKey(userID, key)).Result()
		if err != nil {
			log.Printf("[redis] 降级: %v", err)
			return true
		}
		if n == 0 {
			return false
		}
	}
	return true
}

func uploadKey(userID int64, key string) string {
	return "upload:" + strconv.FormatInt(userID, 10) + ":" + key
}

// randomUUID v4
func randomUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
