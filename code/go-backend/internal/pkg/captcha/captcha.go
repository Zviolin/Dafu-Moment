// Package captcha 图形验证码（与 Node 版 utils/captcha.js 同口径）。
// 手写 SVG，零额外依赖；Redis 键 captcha:{id}，TTL 300 秒，校验后立即删除（一次性）。
package captcha

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	// Chars 字符集：剔除易混淆的 I/L/O/0/1
	Chars   = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	TTLSec  = 300
	svgW    = 120
	svgH    = 40
	randMax = 1 << 62
)

// Service 验证码服务（依赖 Redis；Redis 不可用时生成/校验都失败，fail-closed）
type Service struct {
	rdb *store.Redis
}

// New 构造
func New(rdb *store.Redis) *Service {
	return &Service{rdb: rdb}
}

// Result 生成结果
type Result struct {
	CaptchaID   string
	Text        string
	ImageBase64 string
}

func randInt(max int64) int64 {
	n, err := rand.Int(rand.Reader, big.NewInt(max))
	if err != nil {
		return 0
	}
	return n.Int64()
}

func randHSL(s, l int) string {
	return fmt.Sprintf("hsl(%d, %d%%, %d%%)", randInt(360), s, l)
}

// genText 生成 4 位随机文本（密码学随机源）
func genText() string {
	var b strings.Builder
	for i := 0; i < 4; i++ {
		b.WriteByte(Chars[randInt(int64(len(Chars)))])
	}
	return b.String()
}

// genSVG 生成 SVG：浅色底 + 干扰线 + 逐字符随机字号/偏移/旋转 + 噪点
func genSVG(text string) string {
	var parts strings.Builder
	parts.WriteString(fmt.Sprintf(`<rect width="%d" height="%d" fill="hsl(%d, 40%%, 95%%)"/>`, svgW, svgH, randInt(360)))
	for i := 0; i < 3; i++ {
		parts.WriteString(fmt.Sprintf(
			`<line x1="%d" y1="%d" x2="%d" y2="%d" stroke="%s" stroke-width="1" opacity="0.6"/>`,
			randInt(svgW), randInt(svgH), randInt(svgW), randInt(svgH), randHSL(60, 60)))
	}
	for i := 0; i < len(text); i++ {
		x := 12 + i*26 + int(randInt(5)) - 2
		y := 28 + int(randInt(7)) - 3
		deg := int(randInt(45)) - 22
		fs := 22 + int(randInt(6))
		parts.WriteString(fmt.Sprintf(
			`<text x="%d" y="%d" fill="%s" font-size="%d" font-family="Georgia, 'Times New Roman', serif" font-weight="bold" transform="rotate(%d %d %d)">%s</text>`,
			x, y, randHSL(65, 32), fs, deg, x, y, string(text[i])))
	}
	for i := 0; i < 20; i++ {
		parts.WriteString(fmt.Sprintf(
			`<circle cx="%d" cy="%d" r="1" fill="%s" opacity="0.5"/>`,
			randInt(svgW), randInt(svgH), randHSL(50, 55)))
	}
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">%s</svg>`,
		svgW, svgH, svgW, svgH, parts.String())
}

// Create 生成验证码并写入 Redis（Redis 异常直接上抛：无法落库即无法校验）
func (s *Service) Create(ctx context.Context) (*Result, error) {
	id := randomUUID()
	text := genText()
	if err := s.rdb.Set(ctx, "captcha:"+id, text, TTLSec*time.Second).Err(); err != nil {
		return nil, err
	}
	svg := genSVG(text)
	return &Result{
		CaptchaID:   id,
		Text:        text,
		ImageBase64: "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(svg)),
	}, nil
}

// Verify 校验验证码（一次性：读取后无论对错立即删除；忽略大小写与首尾空白）
// Redis 异常按校验失败处理（无法验证即不放行）
func (s *Service) Verify(ctx context.Context, id, code string) bool {
	if len(id) < 8 || len(id) > 64 {
		return false
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return false
	}
	key := "captcha:" + id
	answer, err := s.rdb.Get(ctx, key).Result()
	_, _ = s.rdb.Del(ctx, key).Result()
	if err != nil {
		return false
	}
	return answer != "" && strings.EqualFold(answer, code)
}

// Assert 断言验证码通过，否则 422/40001
func (s *Service) Assert(ctx context.Context, id, code string) error {
	if !s.Verify(ctx, id, code) {
		return response.Invalid("验证码错误或已过期")
	}
	return nil
}

// randomUUID v4（不引入第三方，RFC 4122 格式，与 Node crypto.randomUUID 同形态）
func randomUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
