// Redis 客户端与降级包装，对应 Node 版 backend/src/db/redis.js。
// 口径：Redis 挂掉时核心浏览仍可用（NFR-4），频控/验证码等敏感链路按 fail-closed 处理。
package store

import (
	"context"
	"log"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/dafu-shike/go-backend/internal/config"
)

// Redis 包装客户端
type Redis struct {
	*redis.Client
}

// OpenRedis 建立连接（不 ping 阻塞：Redis 不可用时由调用方降级）
func OpenRedis(c *config.RedisConfig) *Redis {
	client := redis.NewClient(&redis.Options{
		Addr:         c.Host + ":" + strconv.Itoa(c.Port),
		MaxRetries:   1,
		DialTimeout:  3 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	})
	return &Redis{client}
}

// IncrWithTTL 固定窗口计数：INCR + 首次 EXPIRE；异常返回 0（放行）
func (r *Redis) IncrWithTTL(ctx context.Context, key string, windowSec int) int64 {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	n, err := r.Incr(ctx, key).Result()
	if err != nil {
		log.Printf("[redis] 降级: %v", err)
		return 0
	}
	if n == 1 {
		_ = r.Expire(ctx, key, time.Duration(windowSec)*time.Second).Err()
	}
	return n
}
