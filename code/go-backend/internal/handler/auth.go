// Package handler · 认证类接口（验证码 / 注册 / 登录 / 我的 / 福大统一身份）。
package handler

import (
	"net/http"
	"regexp"
	"strings"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/captcha"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

var reEmail = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

// AuthHandler 认证接口
type AuthHandler struct {
	svc     *service.AuthService
	captcha *captcha.Service
	cfg     *config.Config
}

// NewAuthHandler 构造
func NewAuthHandler(svc *service.AuthService, cap *captcha.Service, cfg *config.Config) *AuthHandler {
	return &AuthHandler{svc: svc, captcha: cap, cfg: cfg}
}

type authBody struct {
	Username    string      `json:"username"`
	Password    string      `json:"password"`
	Nickname    string      `json:"nickname"`
	CaptchaID   string      `json:"captchaId"`
	CaptchaCode string      `json:"captchaCode"`
	Ticket      string      `json:"ticket"`
	StudentID   interface{} `json:"studentId"`
}

// Captcha GET /api/auth/captcha：SVG 验证码；DEBUG=true 额外带明文 debugCode
func (h *AuthHandler) Captcha(w http.ResponseWriter, r *http.Request) {
	res, err := h.captcha.Create(r.Context())
	if err != nil {
		response.Fail(w, err)
		return
	}
	data := map[string]interface{}{
		"captchaId":   res.CaptchaID,
		"imageBase64": res.ImageBase64,
	}
	if h.cfg.Debug {
		data["debugCode"] = res.Text
	}
	response.OK(w, data)
}

// Register POST /api/auth/register
func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var b authBody
	if err := decodeJSON(r, &b); err != nil {
		response.Fail(w, response.Invalid("请求体格式不正确"))
		return
	}
	if err := h.captcha.Assert(r.Context(), b.CaptchaID, b.CaptchaCode); err != nil {
		response.Fail(w, err)
		return
	}
	data, err := h.svc.Register(b.Username, b.Password, b.Nickname)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Login POST /api/auth/login
func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var b authBody
	if err := decodeJSON(r, &b); err != nil {
		response.Fail(w, response.Invalid("请求体格式不正确"))
		return
	}
	if err := h.captcha.Assert(r.Context(), b.CaptchaID, b.CaptchaCode); err != nil {
		response.Fail(w, err)
		return
	}
	data, err := h.svc.Login(b.Username, b.Password)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Me GET /api/auth/me（write_required）
func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.Me(u)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// FZUCASMode GET /api/auth/fzu/cas/mode
func (h *AuthHandler) FZUCASMode(w http.ResponseWriter, r *http.Request) {
	response.OK(w, h.svc.CASModeInfo())
}

// FZUCASLogin GET /api/auth/fzu/cas/login：real 模式 302 到校方登录页
func (h *AuthHandler) FZUCASLogin(w http.ResponseWriter, r *http.Request) {
	u := h.svc.CASLoginURL()
	if u == "" {
		response.Fail(w, response.Invalid("当前环境未配置福大 CAS，请使用学号 + 口令登录"))
		return
	}
	http.Redirect(w, r, u, http.StatusFound)
}

// FZUBind POST /api/auth/fzu/bind（write_required）
func (h *AuthHandler) FZUBind(w http.ResponseWriter, r *http.Request) {
	var b authBody
	if err := decodeJSON(r, &b); err != nil {
		response.Fail(w, response.Invalid("请求体格式不正确"))
		return
	}
	data, err := h.svc.FZUBind(middleware.FromContext(r.Context()), b.Ticket, b.StudentID, b.Password)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// FZUUnbind DELETE /api/auth/fzu/bind（write_required）
func (h *AuthHandler) FZUUnbind(w http.ResponseWriter, r *http.Request) {
	data, err := h.svc.FZUUnbind(middleware.FromContext(r.Context()))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// FZUSSO POST /api/auth/fzu/sso
func (h *AuthHandler) FZUSSO(w http.ResponseWriter, r *http.Request) {
	var b authBody
	if err := decodeJSON(r, &b); err != nil {
		response.Fail(w, response.Invalid("请求体格式不正确"))
		return
	}
	data, err := h.svc.FZUSSO(b.Ticket, b.StudentID, b.Password)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UpdateProfile PUT /api/me/profile（昵称/邮箱/预设头像/自定义头像）
func (h *AuthHandler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	nickname := strings.TrimSpace(strOrEmpty(b["nickname"]))
	if n := len([]rune(nickname)); n < 1 || n > 32 {
		response.Fail(w, response.Invalid("昵称需 1-32 个字符"))
		return
	}
	var email interface{}
	if v, exists := b["email"]; exists && v != nil && strOrEmpty(v) != "" {
		s := strings.TrimSpace(strOrEmpty(v))
		if !reEmail.MatchString(s) || len(s) > 128 {
			response.Fail(w, response.Invalid("邮箱格式不正确"))
			return
		}
		email = s
	}
	avatar := toInt64(u["avatar"])
	if v, exists := b["avatar"]; exists && v != nil {
		f, ok := parseNumberValue(v)
		if !ok {
			response.Fail(w, response.Invalid("头像编号不合法"))
			return
		}
		avatar = int64(f)
	}
	if avatar < 0 || avatar > 8 {
		response.Fail(w, response.Invalid("头像编号不合法"))
		return
	}
	var avatarKey interface{}
	if k := strOrEmpty(b["avatarObjectKey"]); k != "" {
		avatarKey = truncateRune(k, 255)
	}
	data, err := h.svc.UpdateProfile(toInt64(u["id"]), nickname, email, avatar, avatarKey)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ChangePassword PUT /api/me/password
func (h *AuthHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	if err := h.svc.ChangePassword(toInt64(u["id"]), strOrEmpty(b["oldPassword"]), strOrEmpty(b["newPassword"])); err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, nil)
}

// ChangeFZUPassword PUT /api/me/fzu/password
func (h *AuthHandler) ChangeFZUPassword(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	_ = decodeJSON(r, &b)
	data, err := h.svc.ChangeFZUPassword(toInt64(u["id"]), strOrEmpty(b["oldPassword"]),
		strOrEmpty(b["newPassword"]), strOrEmpty(b["confirmPassword"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	data["message"] = "统一身份口令已更新"
	response.OK(w, data)
}
