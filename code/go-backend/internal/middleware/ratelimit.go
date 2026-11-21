// Redis 固定窗口限流中间件（rl:{action}:{userId}:{bucket}），对应 Node 版 middleware/rate-limit.js。
// Redis 不可用降级放行（NFR-4）。
package middleware

import (
	"fmt"
	"net"
	"net/http"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// RateLimit 工厂：action 动作名，max 窗口内最大次数，windowSec 窗口秒数
func RateLimit(rdb *store.Redis, action string, max, windowSec int) Middleware {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			uid := "anon"
			if u := FromContext(r.Context()); u != nil {
				uid = fmt.Sprintf("%v", u["id"])
			} else {
				uid = clientIP(r)
			}
			bucket := time.Now().Unix() / int64(windowSec)
			key := fmt.Sprintf("rl:%s:%s:%d", action, uid, bucket)
			if n := rdb.IncrWithTTL(r.Context(), key, windowSec); n > int64(max) {
				response.Fail(w, response.TooMany(""))
				return
			}
			next(w, r)
		}
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
