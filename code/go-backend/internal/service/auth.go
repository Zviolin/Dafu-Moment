// Package service · 认证与统一身份（与 Node 版 routes/index.js 认证段 + fzu-account/fzu-cas 同口径）。
package service

import (
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

var (
	reUsername = regexp.MustCompile(`^[a-zA-Z0-9_]{3,32}$`)
	// 福州大学学号/工号口径：9 位纯数字
	reFZUID = regexp.MustCompile(`^\d{9}$`)
)

// AuthService 认证服务
type AuthService struct {
	db  *store.DB
	cfg *config.Config
}

// NewAuthService 构造
func NewAuthService(db *store.DB, cfg *config.Config) *AuthService {
	return &AuthService{db: db, cfg: cfg}
}

// SignToken 签发 JWT（7 天，与 Node 的 expiresIn: '7d' 一致）
func (s *AuthService) SignToken(uid int64) (string, error) {
	claims := jwt.MapClaims{
		"uid": uid,
		"exp": time.Now().Add(7 * 24 * time.Hour).Unix(),
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(s.cfg.JWTSecret))
	if err != nil {
		return "", err
	}
	return token, nil
}

// Register 注册：用户名 3-32 位字母数字下划线，密码 ≥6 位
func (s *AuthService) Register(username, password, nickname string) (map[string]interface{}, error) {
	if !reUsername.MatchString(username) {
		return nil, response.Invalid("用户名需 3-32 位字母/数字/下划线")
	}
	if len(password) < 6 {
		return nil, response.Invalid("密码至少 6 位")
	}
	dup, err := s.db.QueryOne("SELECT id FROM `user` WHERE username = ?", username)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("用户名已被注册", nil)
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 10)
	if err != nil {
		return nil, err
	}
	if nickname == "" {
		nickname = username
	}
	nickname = truncateRunes(nickname, 32)

	res, err := s.db.Exec("INSERT INTO `user` (username, password, nickname) VALUES (?, ?, ?)",
		username, string(hash), nickname)
	if err != nil {
		return nil, err
	}
	uid, _ := res.LastInsertId()
	token, err := s.SignToken(uid)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"token": token,
		"user": map[string]interface{}{
			"id": uid, "username": username, "nickname": nickname,
			"email": nil, "avatar": 0, "avatar_object_key": nil,
			"fzu_uid": nil, "fzu_name": nil, "fzu_verified": false,
			"fzu_must_change_password": false, "role": 0, "status": 0,
		},
	}, nil
}

// Login 登录：校验口令并写 last_login_at
func (s *AuthService) Login(username, password string) (map[string]interface{}, error) {
	user, err := s.db.QueryOne("SELECT * FROM `user` WHERE username = ?", username)
	if err != nil {
		return nil, err
	}
	if user == nil || bcrypt.CompareHashAndPassword([]byte(asString(user["password"])), []byte(password)) != nil {
		return nil, response.Invalid("用户名或密码错误")
	}
	if _, err := s.db.Exec("UPDATE `user` SET last_login_at = NOW() WHERE id = ?", user["id"]); err != nil {
		return nil, err
	}
	token, err := s.SignToken(asInt64(user["id"]))
	if err != nil {
		return nil, err
	}
	mustChange, err := s.MustChangeOf(user["fzu_uid"])
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"token": token,
		"user": map[string]interface{}{
			"id": user["id"], "username": asString(user["username"]), "nickname": asString(user["nickname"]),
			"email": nullIfEmpty(user["email"]), "avatar": user["avatar"], "avatar_object_key": nullIfEmpty(user["avatar_object_key"]),
			"fzu_uid": nullIfEmpty(user["fzu_uid"]), "fzu_name": nullIfEmpty(user["fzu_name"]),
			"fzu_verified": asInt(user["fzu_verified"]) == 1,
			"role":         user["role"], "status": user["status"],
			"fzu_must_change_password": mustChange,
		},
	}, nil
}

// Me 我的信息
func (s *AuthService) Me(u store.Row) (map[string]interface{}, error) {
	mustChange, err := s.MustChangeOf(u["fzu_uid"])
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"id": u["id"], "username": asString(u["username"]), "nickname": asString(u["nickname"]),
		"email": nullIfEmpty(u["email"]), "avatar": u["avatar"], "avatar_object_key": nullIfEmpty(u["avatar_object_key"]),
		"fzu_uid": nullIfEmpty(u["fzu_uid"]), "fzu_name": nullIfEmpty(u["fzu_name"]),
		"fzu_verified":             asInt(u["fzu_verified"]) == 1,
		"fzu_must_change_password": mustChange,
		"role":                     u["role"], "status": u["status"],
	}, nil
}

/* ---------------- 福大统一身份认证 ---------------- */

// CASMode 当前模式：env 凭证齐备 → real，否则 demo
func (s *AuthService) CASMode() string {
	if s.cfg.FZUCAS.BaseURL != "" && s.cfg.FZUCAS.Service != "" {
		return "real"
	}
	return "demo"
}

// CASModeInfo 模式信息（demo 模式下发统一初始口令提示）
func (s *AuthService) CASModeInfo() map[string]interface{} {
	data := map[string]interface{}{"mode": s.CASMode()}
	if data["mode"] == "real" {
		data["loginUrl"] = "/api/auth/fzu/cas/login"
	} else {
		data["initialPassword"] = s.cfg.FZUCAS.InitialPassword
		data["initialPasswordHint"] = "任一学号首次登录均使用统一初始口令，登录后请在「我的 → 统一身份口令」自行修改"
	}
	return data
}

// CASLoginURL 校方登录页地址（real 模式）；demo 返回空串
func (s *AuthService) CASLoginURL() string {
	if s.CASMode() != "real" {
		return ""
	}
	return strings.TrimRight(s.cfg.FZUCAS.BaseURL, "/") + "/login?service=" + url.QueryEscape(s.cfg.FZUCAS.Service)
}

// FZUCredential 校验通过的统一身份
type FZUCredential struct {
	UID        string
	Name       string
	MustChange bool
}

// AssertCAS 按当前模式校验 SSO/绑定凭据
// real 模式只认 ticket；demo 模式认学号 + 托管口令
func (s *AuthService) AssertCAS(ticket string, studentID, password interface{}) (*FZUCredential, error) {
	if s.CASMode() == "real" {
		if ticket == "" {
			return nil, response.Invalid("当前已接入真实统一身份认证，请通过「福州大学统一身份认证」页面授权")
		}
		cas, err := s.validateCASTicket(ticket)
		if err != nil || cas == nil {
			return nil, response.Invalid("统一身份认证校验失败或票据已过期，请重新授权登录")
		}
		return &FZUCredential{UID: cas.UID, Name: cas.Name, MustChange: false}, nil
	}
	if ticket != "" {
		return nil, response.Invalid("当前环境未配置真实 CAS，请使用学号 + 口令登录")
	}
	return s.VerifyFZUCredential(asStringValue(studentID), asStringValue(password))
}

// casIdentity CAS serviceValidate 解析结果
type casIdentity struct {
	UID  string
	Name string
}

// validateCASTicket 调学校 serviceValidate，零依赖解析 XML
func (s *AuthService) validateCASTicket(ticket string) (*casIdentity, error) {
	c := s.cfg.FZUCAS
	endpoint := strings.TrimRight(c.BaseURL, "/") + c.ValidatePath +
		"?ticket=" + url.QueryEscape(ticket) + "&service=" + url.QueryEscape(c.Service)
	client := &http.Client{Timeout: time.Duration(c.TimeoutMS) * time.Millisecond}
	resp, err := client.Get(endpoint)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("CAS 校验 HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	return parseCASXML(string(body)), nil
}

// parseCASXML 兼容标准 CAS 2.0/3.0 与金智 authserver 变体
func parseCASXML(xmlStr string) *casIdentity {
	if !strings.Contains(xmlStr, "<cas:authenticationSuccess>") {
		return nil
	}
	var payload struct {
		User       string `xml:"user"`
		Attributes struct {
			CN          string `xml:"cn"`
			Name        string `xml:"name"`
			DisplayName string `xml:"displayName"`
			LocalName   string `xml:"姓名"`
		} `xml:"attributes"`
	}
	// 命名空间前缀在 encoding/xml 里被忽略，直接按本地名解析
	if err := xml.Unmarshal([]byte(extractCASSuccess(xmlStr)), &payload); err != nil {
		return nil
	}
	uid := strings.TrimSpace(payload.User)
	if uid == "" {
		return nil
	}
	name := firstNonEmpty(payload.Attributes.CN, payload.Attributes.Name, payload.Attributes.DisplayName, payload.Attributes.LocalName, uid)
	return &casIdentity{UID: uid, Name: name}
}

// extractCASSuccess 截取 <cas:authenticationSuccess>…</cas:authenticationSuccess> 并去掉前缀，
// 便于 encoding/xml 解析（它不保留命名空间前缀）。
func extractCASSuccess(xmlStr string) string {
	start := strings.Index(xmlStr, "<cas:authenticationSuccess>")
	if start < 0 {
		return ""
	}
	start += len("<cas:authenticationSuccess>")
	end := strings.Index(xmlStr[start:], "</cas:authenticationSuccess>")
	if end < 0 {
		return ""
	}
	frag := xmlStr[start : start+end]
	frag = strings.ReplaceAll(frag, "<cas:", "<")
	frag = strings.ReplaceAll(frag, "</cas:", "</")
	return "<root>" + frag + "</root>"
}

// FZUBind 绑定统一身份（登录态）：学号已绑定其他账号 → 409
func (s *AuthService) FZUBind(u store.Row, ticket string, studentID, password interface{}) (map[string]interface{}, error) {
	cas, err := s.AssertCAS(ticket, studentID, password)
	if err != nil {
		return nil, err
	}
	uid := asInt64(u["id"])
	dup, err := s.db.QueryOne("SELECT id FROM `user` WHERE fzu_uid = ? AND id <> ?", cas.UID, uid)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("该学号已绑定其他账号", nil)
	}
	if _, err := s.db.Exec("UPDATE `user` SET fzu_uid = ?, fzu_name = ?, fzu_verified = 1 WHERE id = ?",
		cas.UID, cas.Name, uid); err != nil {
		return nil, err
	}
	if err := s.EnsureFZUAccount(cas.UID); err != nil {
		return nil, err
	}
	if err := s.LinkFZUUser(cas.UID, uid); err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"fzu_uid": cas.UID, "fzu_name": cas.Name, "fzu_verified": true,
		"fzu_must_change_password": cas.MustChange,
	}, nil
}

// FZUUnbind 解绑（口令托管记录保留）
func (s *AuthService) FZUUnbind(u store.Row) (map[string]interface{}, error) {
	uid := asInt64(u["id"])
	if fzuUID := asString(u["fzu_uid"]); fzuUID != "" {
		if _, err := s.db.Exec("UPDATE fzu_account SET user_id = NULL WHERE uid = ?", fzuUID); err != nil {
			return nil, err
		}
	}
	if _, err := s.db.Exec("UPDATE `user` SET fzu_uid = NULL, fzu_name = NULL, fzu_verified = 0 WHERE id = ?", uid); err != nil {
		return nil, err
	}
	return map[string]interface{}{"fzu_uid": nil, "fzu_name": nil, "fzu_verified": false}, nil
}

// FZUSSO SSO 登录：已绑定 → 直接签 JWT；登录名=学号的存量账号 → 补绑定；全新学号 → 自动建号
func (s *AuthService) FZUSSO(ticket string, studentID, password interface{}) (map[string]interface{}, error) {
	cas, err := s.AssertCAS(ticket, studentID, password)
	if err != nil {
		return nil, err
	}
	user, err := s.db.QueryOne("SELECT * FROM `user` WHERE fzu_uid = ?", cas.UID)
	if err != nil {
		return nil, err
	}
	if user == nil {
		legacy, lerr := s.db.QueryOne("SELECT * FROM `user` WHERE username = ?", cas.UID)
		if lerr != nil {
			return nil, lerr
		}
		if legacy != nil {
			if _, err := s.db.Exec("UPDATE `user` SET fzu_uid = ?, fzu_name = ?, fzu_verified = 1 WHERE id = ?",
				cas.UID, cas.Name, legacy["id"]); err != nil {
				return nil, err
			}
			user, err = s.db.QueryOne("SELECT * FROM `user` WHERE id = ?", legacy["id"])
			if err != nil {
				return nil, err
			}
		} else {
			localPwd, err := bcrypt.GenerateFromPassword([]byte(fmt.Sprintf("fzu-%s-%d", cas.UID, time.Now().UnixMilli())), 10)
			if err != nil {
				return nil, err
			}
			res, err := s.db.Exec(
				"INSERT INTO `user` (username, password, nickname, fzu_uid, fzu_name, fzu_verified) VALUES (?, ?, ?, ?, ?, 1)",
				cas.UID, string(localPwd), cas.Name, cas.UID, cas.Name)
			if err != nil {
				return nil, err
			}
			newID, _ := res.LastInsertId()
			user, err = s.db.QueryOne("SELECT * FROM `user` WHERE id = ?", newID)
			if err != nil {
				return nil, err
			}
		}
	}
	created := user["last_login_at"] == nil
	uid := asInt64(user["id"])
	if _, err := s.db.Exec("UPDATE `user` SET last_login_at = NOW() WHERE id = ?", uid); err != nil {
		return nil, err
	}
	if err := s.EnsureFZUAccount(cas.UID); err != nil {
		return nil, err
	}
	if err := s.LinkFZUUser(cas.UID, uid); err != nil {
		return nil, err
	}
	token, err := s.SignToken(uid)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"token": token,
		"user": map[string]interface{}{
			"id": uid, "username": asString(user["username"]), "nickname": asString(user["nickname"]),
			"email": nullIfEmpty(user["email"]), "avatar": user["avatar"], "avatar_object_key": nullIfEmpty(user["avatar_object_key"]),
			"fzu_uid": cas.UID, "fzu_name": cas.Name, "fzu_verified": true,
			"role": user["role"], "status": user["status"],
			"fzu_must_change_password": cas.MustChange,
		},
		"created":              created,
		"must_change_password": cas.MustChange,
	}, nil
}

/* ---------------- 统一身份口令托管（fzu_account） ---------------- */

// DemoNameOf 演示桩姓名：同学号恒同名
func DemoNameOf(uid string) string {
	surnames := []string{"王", "李", "张", "刘", "陈", "杨", "黄", "赵", "吴", "周"}
	given := []string{"志强", "晓明", "佳怡", "俊杰", "雨桐", "浩然", "欣然", "子轩", "思远", "梦琪"}
	h := 0
	if len(uid) >= 4 {
		_, _ = fmt.Sscanf(uid[len(uid)-4:], "%d", &h)
	}
	return surnames[h%10] + given[(h/10)%10]
}

func (s *AuthService) assertFZUID(v string) (string, error) {
	uid := strings.TrimSpace(v)
	if !reFZUID.MatchString(uid) {
		return "", response.Invalid("学号格式不正确（福州大学学号为 9 位数字，如 102400207）")
	}
	return uid, nil
}

func (s *AuthService) assertFZUPassword(v, label string) (string, error) {
	if stringLength(v) < s.cfg.FZUCAS.PasswordMin {
		return "", response.Invalid(fmt.Sprintf("%s至少 %d 位", label, s.cfg.FZUCAS.PasswordMin))
	}
	if stringLength(v) > 64 {
		return "", response.Invalid(label + "最多 64 位")
	}
	return v, nil
}

// FindFZUAccount 读账号行
func (s *AuthService) FindFZUAccount(uid string) (store.Row, error) {
	return s.db.QueryOne("SELECT uid, name, password, must_change, user_id, last_login_at FROM fzu_account WHERE uid = ?", uid)
}

// EnsureFZUAccount 不存在时用统一初始口令建档（bcrypt 10 轮）
func (s *AuthService) EnsureFZUAccount(uid string) error {
	row, err := s.FindFZUAccount(uid)
	if err != nil {
		return err
	}
	if row != nil {
		return nil
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(s.cfg.FZUCAS.InitialPassword), 10)
	if err != nil {
		return err
	}
	// 并发首登可能撞唯一键：重复即视为已建档
	_, err = s.db.Exec("INSERT INTO fzu_account (uid, name, password, must_change) VALUES (?, ?, ?, 1)",
		uid, DemoNameOf(uid), string(hash))
	if err != nil && !isDuplicateKey(err) {
		return err
	}
	return nil
}

// VerifyFZUCredential demo 模式校验：未建档只认初始口令；已建档 bcrypt 比对托管口令
func (s *AuthService) VerifyFZUCredential(studentID, password string) (*FZUCredential, error) {
	uid, err := s.assertFZUID(studentID)
	if err != nil {
		return nil, err
	}
	pwd, err := s.assertFZUPassword(password, "统一身份口令")
	if err != nil {
		return nil, err
	}
	row, err := s.FindFZUAccount(uid)
	if err != nil {
		return nil, err
	}
	if row == nil {
		if pwd != s.cfg.FZUCAS.InitialPassword {
			return nil, response.Invalid("首次登录请使用统一初始口令 " + s.cfg.FZUCAS.InitialPassword)
		}
		if err := s.EnsureFZUAccount(uid); err != nil {
			return nil, err
		}
		row, err = s.FindFZUAccount(uid)
		if err != nil {
			return nil, err
		}
	} else if bcrypt.CompareHashAndPassword([]byte(asString(row["password"])), []byte(pwd)) != nil {
		return nil, response.Invalid("统一身份口令不正确")
	}
	return &FZUCredential{UID: uid, Name: asString(row["name"]), MustChange: asInt(row["must_change"]) == 1}, nil
}

// LinkFZUUser 关联本地账号并刷新最近登录时间
func (s *AuthService) LinkFZUUser(uid string, userID int64) error {
	_, err := s.db.Exec("UPDATE fzu_account SET user_id = ?, last_login_at = NOW() WHERE uid = ?", userID, uid)
	return err
}

// MustChangeOf 本人是否仍在使用初始口令
func (s *AuthService) MustChangeOf(fzuUID interface{}) (bool, error) {
	uid := asString(fzuUID)
	if uid == "" {
		return false, nil
	}
	row, err := s.db.QueryOne("SELECT must_change FROM fzu_account WHERE uid = ?", uid)
	if err != nil {
		return false, err
	}
	return row != nil && asInt(row["must_change"]) == 1, nil
}

// UpdateProfile 修改个人资料（昵称/邮箱/预设头像/自定义头像）
// UpdateProfile 更新昵称 / 邮箱 / 头像。
// email 与 avatarKey 传 nil 表示「本次不改」，而不是「清空」：
// 编辑资料弹窗只改昵称和头像，若按覆盖写会把用户已有邮箱抹掉（2026-12-14 修复）。
func (s *AuthService) UpdateProfile(userID int64, nickname string, email interface{}, avatar int64, avatarKey interface{}) (map[string]interface{}, error) {
	sets := []string{"nickname = ?", "avatar = ?"}
	args := []interface{}{nickname, avatar}
	if email != nil {
		sets = append(sets, "email = ?")
		args = append(args, email)
	}
	if avatarKey != nil {
		sets = append(sets, "avatar_object_key = ?")
		args = append(args, avatarKey)
	}
	args = append(args, userID)
	if _, err := s.db.Exec("UPDATE `user` SET "+strings.Join(sets, ", ")+" WHERE id = ?", args...); err != nil {
		return nil, err
	}
	// 返回更新后的完整资料：前端直接合并进 store，不用再发一次 /auth/me
	row, err := s.db.QueryOne("SELECT nickname, email, avatar, avatar_object_key FROM `user` WHERE id = ?", userID)
	if err != nil || row == nil {
		return map[string]interface{}{"nickname": nickname, "email": email, "avatar": avatar, "avatar_object_key": avatarKey}, nil
	}
	return map[string]interface{}{
		"nickname":          row["nickname"],
		"email":             nullIfEmpty(row["email"]),
		"avatar":            row["avatar"],
		"avatar_object_key": nullIfEmpty(row["avatar_object_key"]),
	}, nil
}

// ChangePassword 修改本地密码（验证旧密码 + 新密码 ≥6 位）
func (s *AuthService) ChangePassword(userID int64, oldPassword, newPassword string) error {
	if len(newPassword) < 6 {
		return response.Invalid("新密码至少 6 位")
	}
	u, err := s.db.QueryOne("SELECT password FROM `user` WHERE id = ?", userID)
	if err != nil {
		return err
	}
	if u == nil || bcrypt.CompareHashAndPassword([]byte(asString(u["password"])), []byte(oldPassword)) != nil {
		return response.Invalid("旧密码不正确")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), 10)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("UPDATE `user` SET password = ? WHERE id = ?", string(hash), userID)
	return err
}

// ChangeFZUPassword 本人修改统一身份口令（新口令 + 确认口令 + 当前口令）
func (s *AuthService) ChangeFZUPassword(userID int64, oldPassword, newPassword, confirmPassword string) (map[string]interface{}, error) {
	user, err := s.db.QueryOne("SELECT id, fzu_uid FROM `user` WHERE id = ?", userID)
	if err != nil {
		return nil, err
	}
	if user == nil || asString(user["fzu_uid"]) == "" {
		return nil, response.Invalid("当前账号尚未绑定福大统一身份认证")
	}
	uid := asString(user["fzu_uid"])
	if err := s.EnsureFZUAccount(uid); err != nil {
		return nil, err
	}
	row, err := s.FindFZUAccount(uid)
	if err != nil {
		return nil, err
	}

	oldPwd, err := s.assertFZUPassword(oldPassword, "当前统一身份口令")
	if err != nil {
		return nil, err
	}
	nextPwd, err := s.assertFZUPassword(newPassword, "新统一身份口令")
	if err != nil {
		return nil, err
	}
	if nextPwd != confirmPassword {
		return nil, response.Invalid("两次输入的新口令不一致")
	}
	if nextPwd == s.cfg.FZUCAS.InitialPassword {
		return nil, response.Invalid("新口令不能与统一初始口令相同")
	}
	if bcrypt.CompareHashAndPassword([]byte(asString(row["password"])), []byte(oldPwd)) != nil {
		return nil, response.Invalid("当前统一身份口令不正确")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(nextPwd), 10)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec("UPDATE fzu_account SET password = ?, must_change = 0, user_id = ? WHERE uid = ?",
		string(hash), userID, uid); err != nil {
		return nil, err
	}
	return map[string]interface{}{"uid": uid, "must_change": false}, nil
}

/* ---------------- 小工具 ---------------- */

func asInt64(v interface{}) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case float64:
		return int64(x)
	case int:
		return int64(x)
	case []byte:
		var n int64
		_, _ = fmt.Sscanf(string(x), "%d", &n)
		return n
	case string:
		var n int64
		_, _ = fmt.Sscanf(x, "%d", &n)
		return n
	}
	return 0
}

func asStringValue(v interface{}) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case float64:
		return fmt.Sprintf("%.0f", x)
	case int:
		return fmt.Sprintf("%d", x)
	case bool:
		return fmt.Sprintf("%t", x)
	}
	return fmt.Sprint(v)
}

func nullIfEmpty(v interface{}) interface{} {
	if v == nil {
		return nil
	}
	if sv, ok := v.(string); ok && sv == "" {
		return nil
	}
	return v
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func truncateRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

// stringLength JS 的 .length 按 UTF-16 码元计数；对 BMP 字符与 rune 数一致
func stringLength(s string) int {
	return len([]rune(s))
}

func isDuplicateKey(err error) bool {
	if err == nil {
		return false
	}
	s := err.Error()
	return strings.Contains(s, "Error 1062") || strings.Contains(s, "Duplicate entry")
}

/* ---------------- 后台：SSO 账号管理（fzu_account） ---------------- */

// ListFZUAccounts 后台账号列表（关键词检索 + 分页 + 强制改密计数）
func (s *AuthService) ListFZUAccounts(keyword string, page, size int) (map[string]interface{}, error) {
	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = 20
	}
	if size > 50 {
		size = 50
	}
	kw := strings.TrimSpace(keyword)
	where := ""
	params := []interface{}{}
	if kw != "" {
		like := "%" + kw + "%"
		where = "WHERE a.uid LIKE ? OR a.name LIKE ? OR u.nickname LIKE ?"
		params = append(params, like, like, like)
	}
	total, err := s.db.QueryOne(
		"SELECT COUNT(*) n, SUM(a.must_change = 1) m FROM fzu_account a\n"+
			" LEFT JOIN `user` u ON u.id = a.user_id "+where, params...)
	if err != nil {
		return nil, err
	}
	listParams := append(append([]interface{}{}, params...), size, (page-1)*size)
	rows, err := s.db.Query(
		"SELECT a.uid, a.name, a.must_change, a.user_id, a.last_login_at, a.created_at,\n"+
			"        u.username, u.nickname\n"+
			" FROM fzu_account a LEFT JOIN `user` u ON u.id = a.user_id\n"+
			" "+where+" ORDER BY a.created_at DESC, a.uid DESC LIMIT ? OFFSET ?", listParams...)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		var userID interface{}
		if r["user_id"] != nil {
			userID = store.ToInt(r["user_id"])
		}
		var username, nickname interface{}
		if asString(r["username"]) != "" {
			username = asString(r["username"])
		}
		if asString(r["nickname"]) != "" {
			nickname = asString(r["nickname"])
		}
		list = append(list, map[string]interface{}{
			"uid": asString(r["uid"]), "name": asString(r["name"]),
			"must_change":   store.ToInt(r["must_change"]) == 1,
			"user_id":       userID,
			"username":      username,
			"nickname":      nickname,
			"last_login_at": r["last_login_at"],
			"created_at":    r["created_at"],
		})
	}
	return map[string]interface{}{
		"list": list, "total": store.ToInt(total["n"]),
		"must_change_total": store.ToInt(total["m"]), "page": page, "size": size,
	}, nil
}

// ResetFZUPassword 后台重置统一身份口令（留空则重置为初始口令，重置后强制改密）
func (s *AuthService) ResetFZUPassword(uid string, newPassword interface{}) (map[string]interface{}, error) {
	sid, err := s.assertFZUID(strings.TrimSpace(uid))
	if err != nil {
		return nil, err
	}
	if err := s.EnsureFZUAccount(sid); err != nil {
		return nil, err
	}
	raw := strings.TrimSpace(asString(newPassword))
	pwd := s.cfg.FZUCAS.InitialPassword
	if raw != "" {
		if pwd, err = s.assertFZUPassword(raw, "新统一身份口令"); err != nil {
			return nil, err
		}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(pwd), 10)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec("UPDATE fzu_account SET password = ?, must_change = 1 WHERE uid = ?", string(hash), sid); err != nil {
		return nil, err
	}
	return map[string]interface{}{"uid": sid, "reset_to_initial": pwd == s.cfg.FZUCAS.InitialPassword, "must_change": true}, nil
}
