// 大福食刻 Go 后端 · 程序入口。
//
// 启动：go run ./cmd/server
// 构建：go build -o bin/server ./cmd/server
//
// 与 Node 后端并存：默认监听 3001 端口（Node 版占用 3000），
// 通过 PORT 环境变量可改。响应信封、业务码、字段名与 Node 版完全一致。
package main

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/dafu-shike/go-backend/assets"
	"github.com/dafu-shike/go-backend/internal/app"
	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

func main() {
	cfg := config.Load()
	// Go 版默认 3001，避免与 Node 版 3000 冲突
	if os.Getenv("PORT") == "" {
		cfg.Port = 3001
	}

	db, err := store.Open(&cfg.MySQL)
	if err != nil {
		log.Fatalf("[boot] MySQL 连接失败: %v", err)
	}
	defer db.Close()
	log.Printf("[boot] MySQL 已连接 %s:%d/%s", cfg.MySQL.Host, cfg.MySQL.Port, cfg.MySQL.Database)

	rdb := store.OpenRedis(&cfg.Redis)
	defer rdb.Close()
	log.Printf("[boot] Redis 已配置 %s:%d", cfg.Redis.Host, cfg.Redis.Port)

	minioStore, err := store.OpenMinIO(&cfg.MinIO)
	if err != nil {
		log.Fatalf("[boot] MinIO 初始化失败: %v", err)
	}

	// 封面对象自愈（与 Node 版 ensure_seed_media 同口径）：把内置 165 张封面/门店实拍补齐到 MinIO 空桶
	if sub, subErr := fs.Sub(assets.Covers, "covers"); subErr == nil {
		minioStore.SeedCovers(sub)
	} else {
		log.Printf("[minio] 内置封面目录不可用，跳过自愈: %v", subErr)
	}

	srv := &http.Server{
		Addr:              ":" + strconv.Itoa(cfg.Port),
		Handler:           app.New(cfg, db, rdb, minioStore).Router(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	// 个性化推送调度（与 Node 版同口径：8 点窗口 + 7 天去重，重启自愈）
	service.StartPushScheduler(db)

	go func() {
		log.Printf("[boot] 大福食刻 Go 后端就绪：http://localhost:%d/api/health", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[boot] 监听失败: %v", err)
		}
	}()

	// 优雅关闭
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("[shutdown] 强制关闭: %v", err)
	}
	log.Println("[shutdown] 已退出")
}
