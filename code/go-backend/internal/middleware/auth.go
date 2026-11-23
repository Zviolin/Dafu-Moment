// Package middleware 鉴权四档：可选登录 / 必登录 / 写权限 / 管理员。
// 与 Node 版 backend/src/middleware/auth.js 行为完全一致：
//   - auth_optional  有 token 就挂用户，没有也放行
//   - auth_required  无用户 → 401/40101
//   - write_required 额外检查封禁(40302)/禁言(40302)，禁言到期懒恢复
//   - admin_required 额外要求 role=1，否则 403/40301
package middleware

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

type ctxKey int

const userKey ctxKey = 1

// User 当前登录用户（与 Node 的 req.user 字段一致）
type User = store.Row

// FromContext 取出当前用户；未登录返回 nil
func FromContext(ctx context.Context) User {
	u, _ := ctx.Value(userKey).(User)
	return u
}

func withUser(r *http.Request, u User) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), userKey, u))
}

// LoadUser 解析 Bearer Token 并加载用户；失败/无 token 返回 nil（不报错）
func LoadUser(r *http.Request, db *store.DB, cfg *config.Config) User {
	auth := r.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "Bearer ") {
		return nil
	}
	tokenStr := strings.TrimPrefix(auth, "Bearer ")

	claims := jwt.MapClaims{}
	token, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, jwt.ErrSignatureInvalid
		}
		return []byte(cfg.JWTSecret), nil
	})
	if err != nil || !token.Valid {
		return nil
	}
	uidF, ok := claims["uid"].(float64)
	if !ok {
		return nil
	}

	row, err := db.QueryOne(
		"SELECT id, username, nickname, email, avatar, avatar_object_key, fzu_uid, fzu_name, fzu_verified, role, status, muted_until, created_at FROM `user` WHERE id = ?",
		int64(uidF),
	)
	if err != nil || row == nil {
		return nil
	}
	return row
}

// Middleware 鉴权中间件工厂
type Middleware func(next http.HandlerFunc) http.HandlerFunc

// AuthOptional 可选登录
func AuthOptional(db *store.DB, cfg *config.Config) Middleware {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			u := LoadUser(r, db, cfg)
			next(w, withUser(r, u))
		}
	}
}

// AuthRequired 必须登录
func AuthRequired(db *store.DB, cfg *config.Config) Middleware {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			u := LoadUser(r, db, cfg)
			if u == nil {
				response.Fail(w, response.Unauthorized(""))
				return
			}
			next(w, withUser(r, u))
		}
	}
}

// WriteRequired 写操作：封禁/禁言拦截（禁言到期懒恢复）
func WriteRequired(db *store.DB, cfg *config.Config) Middleware {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			u := LoadUser(r, db, cfg)
			if u == nil {
				response.Fail(w, response.Unauthorized(""))
				return
			}
			status := toInt(u["status"])
			if status == 2 {
				response.Fail(w, response.Banned("账号已被封禁（只读模式）"))
				return
			}
			if status == 1 {
				if muted, ok := u["muted_until"]; ok && muted != nil {
					if ts, err := time.Parse(time.RFC3339Nano, toStr(muted)); err == nil && ts.After(time.Now()) {
						response.Fail(w, response.Banned("账号禁言中，暂不能发布内容"))
						return
					}
				}
				// 禁言到期：懒恢复为正常
				_, _ = db.Exec("UPDATE `user` SET status = 0, muted_until = NULL WHERE id = ?", u["id"])
				u["status"] = int64(0)
			}
			next(w, withUser(r, u))
		}
	}
}

// AdminRequired 管理员（role=1）
func AdminRequired(db *store.DB, cfg *config.Config) Middleware {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			u := LoadUser(r, db, cfg)
			if u == nil {
				response.Fail(w, response.Unauthorized(""))
				return
			}
			if toInt(u["role"]) != 1 {
				response.Fail(w, response.Forbidden("需要管理员权限"))
				return
			}
			next(w, withUser(r, u))
		}
	}
}

func toInt(v interface{}) int {
	switch x := v.(type) {
	case int64:
		return int(x)
	case float64:
		return int(x)
	case int:
		return x
	}
	return 0
}

func toStr(v interface{}) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}
