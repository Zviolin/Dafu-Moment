package store

import (
	"bytes"
	"context"
	"io/fs"
	"log"
	"path"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
)

// CoverMIME 扩展名 → Content-Type（与 Node 版 seed-media.js 同口径）
var CoverMIME = map[string]string{
	"jpg":  "image/jpeg",
	"jpeg": "image/jpeg",
	"png":  "image/png",
	"webp": "image/webp",
	"gif":  "image/gif",
}

// SeedCovers 封面对象自愈：把内置的种子封面 / 门店实拍图补齐到 MinIO。
// 与 Node 版 ensure_seed_media 同口径：逐个 stat，缺失或大小不一致才上传；
// 对象键是内容哈希，天然幂等，重复启动只比对不上传。失败只记日志，不阻断启动。
// fsys 的根目录应直接包含 cover/ 与 store/ 两个子目录（调用方用 fs.Sub 去掉外层前缀）。
func (m *MinIO) SeedCovers(fsys fs.FS) {
	started := time.Now()
	total, uploaded, skipped, failed := 0, 0, 0, 0

	_ = fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		key := strings.TrimPrefix(path.Clean(p), "./")
		if !strings.HasPrefix(key, "cover/") && !strings.HasPrefix(key, "store/") {
			return nil
		}
		total++
		data, rerr := fs.ReadFile(fsys, p)
		if rerr != nil {
			failed++
			log.Printf("[minio] 封面读取失败 %s: %v", key, rerr)
			return nil
		}

		statCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		info, serr := m.client.StatObject(statCtx, m.Bucket, key, minio.StatObjectOptions{})
		cancel()
		if serr == nil && info.Size == int64(len(data)) {
			skipped++
			return nil
		}

		ext := strings.ToLower(strings.TrimPrefix(path.Ext(key), "."))
		ct := CoverMIME[ext]
		if ct == "" {
			ct = "application/octet-stream"
		}
		putCtx, cancelPut := context.WithTimeout(context.Background(), 60*time.Second)
		_, perr := m.client.PutObject(putCtx, m.Bucket, key, bytes.NewReader(data), int64(len(data)),
			minio.PutObjectOptions{ContentType: ct})
		cancelPut()
		if perr != nil {
			failed++
			log.Printf("[minio] 封面补齐失败 %s: %v", key, perr)
			return nil
		}
		uploaded++
		return nil
	})

	log.Printf("[minio] 封面对象自愈：内置 %d，上传 %d，已存在 %d，失败 %d（%dms）",
		total, uploaded, skipped, failed, time.Since(started).Milliseconds())
}
