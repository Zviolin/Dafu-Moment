// Package assets 内置种子封面图（cover/ 147 张 + store/ 18 张门店实拍，共 165 张）。
// 通过 go:embed 打进二进制，启动时由 store.MinIO.SeedCovers 自愈补齐到 MinIO 空桶，
// 避免全新部署时前端 /img/<key> 全部 404 裂图。
package assets

import "embed"

// Covers 根目录为 covers/，内含 cover/<yyyymm>/<hash>.<ext> 与 store/<yyyymm>/<hash>.<ext>。
//
//go:embed covers
var Covers embed.FS
