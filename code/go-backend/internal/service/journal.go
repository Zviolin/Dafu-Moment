// Package service · 美食手账（对应 Node 版 journal.service.js）。
// 手账 = 日期 + 标题 + 随笔 + 画布排版（layout JSON 白名单化）。
package service

import (
	"context"
	"encoding/json"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

var reColor = regexp.MustCompile(`^[0-9a-fA-F]{3,8}$`)

// JournalService 手账服务
type JournalService struct {
	db    *store.DB
	minio *store.MinIO
	cfg   *config.Config
}

// NewJournalService 构造
func NewJournalService(db *store.DB, m *store.MinIO, cfg *config.Config) *JournalService {
	return &JournalService{db: db, minio: m, cfg: cfg}
}

// SaveBG 上传自定义纸面背景图 → MinIO（journal-bg/{yyyymm}/{uuid}.png）
func (s *JournalService) SaveBG(ctx context.Context, buf []byte) (map[string]interface{}, error) {
	if len(buf) < 100 {
		return nil, response.Invalid("图片无效")
	}
	if len(buf) > 8*1024*1024 {
		return nil, response.Invalid("背景图不能超过 8MB")
	}
	key := "journal-bg/" + time.Now().Format("200601") + "/" + randomUUID() + ".png"
	if err := s.minio.Put(ctx, key, buf, "image/png"); err != nil {
		return nil, err
	}
	return map[string]interface{}{"url": "/img/" + key}, nil
}

// bgSrcOf 自定义背景 URL 白名单化：仅收 /img/ 路径，bg=3 才生效
func bgSrcOf(body map[string]interface{}) interface{} {
	bg := 0
	if f, ok := toNumber(body["bg"]); ok {
		bg = int(f)
	}
	if bg != 3 {
		return nil
	}
	s := str(body["bg_src"])
	if strings.HasPrefix(s, "/img/") {
		return truncateRunes(s, 255)
	}
	return nil
}

// safeDate 归一化日期（非法/未传 → 服务器当天 +08:00）
func safeDate(raw interface{}) string {
	s := truncateRunes(strings.TrimSpace(str(raw)), 10)
	if regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`).MatchString(s) {
		if t, err := time.Parse("2006-01-02", s); err == nil && t.Format("2006-01-02") == s {
			return s
		}
	}
	return todayStr()
}

// safeLayout 归一化 layout（白名单字段 + 数值范围）
func safeLayout(raw interface{}) []map[string]interface{} {
	var arr []interface{}
	switch x := raw.(type) {
	case []interface{}:
		arr = x
	case string:
		if err := json.Unmarshal([]byte(x), &arr); err != nil {
			return []map[string]interface{}{}
		}
	default:
		return []map[string]interface{}{}
	}
	if len(arr) > 60 {
		arr = arr[:60]
	}
	out := make([]map[string]interface{}, 0, len(arr))
	for _, item := range arr {
		b, ok := item.(map[string]interface{})
		if !ok {
			continue
		}
		kind := "sticker"
		if str(b["kind"]) == "text" {
			kind = "text"
		}
		color := str(b["color"])
		if !reColor.MatchString(color) {
			color = "3a2e1a"
		}
		out = append(out, map[string]interface{}{
			"kind":    kind,
			"sticker": numOr(b["sticker"]),
			"src":     truncateRunes(str(b["src"]), 300),
			"x":       clamp(numOr(b["x"]), -100, 750),
			"y":       clamp(numOr(b["y"]), -100, 1000),
			"w":       clampDefault(numOr(b["w"]), 120, 24, 480),
			"rot":     clamp(numOr(b["rot"]), -180, 180),
			"z":       clampDefault(numOr(b["z"]), 1, 0, 60),
			"text":    truncateRunes(str(b["text"]), 120),
			"color":   color,
			"size":    clampDefault(numOr(b["size"]), 24, 12, 72),
		})
	}
	return out
}

func numOr(v interface{}) float64 {
	if f, ok := toNumber(v); ok {
		return f
	}
	return 0
}

func clamp(v, min, max float64) float64 {
	if math.IsNaN(v) {
		return min
	}
	if v < min {
		return min
	}
	if v > max {
		return max
	}
	return v
}

func clampDefault(v, def, min, max float64) float64 {
	// JS 的 `Number(x) || 默认值`：0 也按缺省处理
	if v == 0 || math.IsNaN(v) {
		v = def
	}
	return clamp(v, min, max)
}

// Create 新建手账
func (s *JournalService) Create(userID int64, body map[string]interface{}) (map[string]interface{}, error) {
	title := truncateRunes(str(body["title"]), 64)
	if title == "" {
		title = "美食手账"
	}
	layout, _ := json.Marshal(safeLayout(body["layout"]))
	res, err := s.db.Exec(
		"INSERT INTO journal (user_id, title, date, text, bg, bg_src, layout, cover) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		userID, title, safeDate(body["date"]), truncateRunes(str(body["text"]), 2000),
		int(numOr(body["bg"])), bgSrcOf(body), string(layout), coverOf(body))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// Update 更新手账（归属校验）
func (s *JournalService) Update(userID, id int64, body map[string]interface{}) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT id FROM journal WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("手账不存在")
	}
	title := truncateRunes(str(body["title"]), 64)
	if title == "" {
		title = "美食手账"
	}
	layout, _ := json.Marshal(safeLayout(body["layout"]))
	if _, err := s.db.Exec(
		"UPDATE journal SET title = ?, text = ?, bg = ?, bg_src = ?, layout = ?, cover = ? WHERE id = ?",
		title, truncateRunes(str(body["text"]), 2000), int(numOr(body["bg"])),
		bgSrcOf(body), string(layout), coverOf(body), id); err != nil {
		return nil, err
	}
	return map[string]interface{}{"id": id}, nil
}

func coverOf(body map[string]interface{}) interface{} {
	if c := str(body["cover"]); c != "" {
		return truncateRunes(c, 255)
	}
	return nil
}

// List 我的手账列表（最近 100 篇）
func (s *JournalService) List(userID int64) ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT id, title, DATE_FORMAT(date, '%Y-%m-%d') AS date, text, bg, bg_src, layout, cover, created_at
         FROM journal WHERE user_id = ? ORDER BY id DESC LIMIT 100`, userID)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, parseLayoutRow(r))
	}
	return out, nil
}

// Get 单篇手账（归属校验）
func (s *JournalService) Get(userID, id int64) (map[string]interface{}, error) {
	row, err := s.db.QueryOne(
		`SELECT id, user_id, title, DATE_FORMAT(date, '%Y-%m-%d') AS date, text, bg, bg_src, layout, cover, created_at
         FROM journal WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("手账不存在")
	}
	return parseLayoutRow(row), nil
}

// Remove 删除手账（归属校验）
func (s *JournalService) Remove(userID, id int64) error {
	res, err := s.db.Exec("DELETE FROM journal WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return response.NotFound("手账不存在")
	}
	return nil
}

// parseLayoutRow layout → 数组（mysql2 可能返回对象或字符串，双形态兼容）
func parseLayoutRow(r store.Row) map[string]interface{} {
	out := make(map[string]interface{}, len(r)+1)
	for k, v := range r {
		out[k] = v
	}
	var layout []interface{}
	switch x := r["layout"].(type) {
	case string:
		if err := json.Unmarshal([]byte(x), &layout); err != nil {
			layout = []interface{}{}
		}
	case []byte:
		if err := json.Unmarshal(x, &layout); err != nil {
			layout = []interface{}{}
		}
	case []interface{}:
		layout = x
	default:
		layout = []interface{}{}
	}
	out["layout"] = layout
	return out
}
