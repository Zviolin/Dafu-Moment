// Package service · 草稿箱（对应 Node 版 draft.service.js）。
package service

import (
	"database/sql"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

var reSpace = regexp.MustCompile(`\s+`)

var draftTypeName = map[int]string{1: "点评", 2: "动态", 3: "长帖", 4: "手账转帖"}
var draftKind = map[int]string{1: "review", 2: "post", 3: "post", 4: "post"}

// DraftService 草稿箱
type DraftService struct {
	db  *store.DB
	cfg *config.Config
}

// NewDraftService 构造
func NewDraftService(db *store.DB, cfg *config.Config) *DraftService {
	return &DraftService{db: db, cfg: cfg}
}

func (s *DraftService) activeCond() string {
	if schema.HasColumn(s.db, "draft", "deleted_at") {
		return " AND deleted_at IS NULL"
	}
	return ""
}

func (s *DraftService) toURLs(raw interface{}) []string {
	arr, ok := raw.([]interface{})
	if !ok {
		return []string{}
	}
	if len(arr) > 9 {
		arr = arr[:9]
	}
	out := make([]string, 0, len(arr))
	for _, v := range arr {
		s := str(v)
		if s == "" {
			continue
		}
		if strings.HasPrefix(s, "/img/") || strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "https://") {
			out = append(out, s)
		} else {
			out = append(out, "/img/"+s)
		}
	}
	return out
}

// shape 草稿行 → 列表卡片
func (s *DraftService) shape(row store.Row) map[string]interface{} {
	payload := parseJSONObject(row["payload"])
	summaryRaw := payload["summary"]
	if summaryRaw == nil {
		summaryRaw = payload["content"]
	}
	if summaryRaw == nil {
		summaryRaw = payload["text"]
	}
	if summaryRaw == nil {
		summaryRaw = payload["title"]
	}
	summary := strings.TrimSpace(reSpace.ReplaceAllString(str(summaryRaw), " "))
	summary = truncateRunes(summary, s.cfg.Numbers.DraftSummaryLen)
	thumbsRaw := payload["images"]
	if thumbsRaw == nil {
		thumbsRaw = payload["imageKeys"]
	}
	if thumbsRaw == nil {
		thumbsRaw = payload["thumbs"]
	}
	draftType := store.ToInt(row["draft_type"])
	kind, ok := draftKind[draftType]
	if !ok {
		kind = "review"
	}
	name, ok := draftTypeName[draftType]
	if !ok {
		name = "草稿"
	}
	return map[string]interface{}{
		"id": row["id"], "draft_type": draftType, "draft_type_name": name, "kind": kind,
		"summary": summary, "thumbs": s.toURLs(thumbsRaw), "payload": payload,
		"created_at": row["created_at"], "updated_at": row["updated_at"],
	}
}

// normalizePayload 校验并归一 payload（对象 / JSON 字符串；超限拒绝）
func (s *DraftService) normalizePayload(raw interface{}) (map[string]interface{}, error) {
	var payload map[string]interface{}
	switch x := raw.(type) {
	case map[string]interface{}:
		payload = x
	case string:
		if err := json.Unmarshal([]byte(x), &payload); err != nil || payload == nil {
			return nil, response.Invalid("payload 需为 JSON 对象")
		}
	case nil:
		return nil, response.Invalid("payload 需为 JSON 对象")
	default:
		return nil, response.Invalid("payload 需为 JSON 对象")
	}
	data, _ := json.Marshal(payload)
	if len(data) > s.cfg.Numbers.DraftPayloadMax {
		return nil, response.Invalid("草稿内容不能超过 64KB")
	}
	return payload, nil
}

// List 我的草稿列表（最近更新在前）
func (s *DraftService) List(userID int64) (map[string]interface{}, error) {
	if !schema.HasTable(s.db, "draft") {
		return map[string]interface{}{
			"available": false, "list": []interface{}{}, "total": 0, "max": s.cfg.Numbers.DraftMax,
		}, nil
	}
	rows, err := s.db.Query(
		`SELECT id, draft_type, payload, created_at, updated_at FROM draft
         WHERE user_id = ?`+s.activeCond()+`
         ORDER BY updated_at DESC, id DESC LIMIT ?`, userID, s.cfg.Numbers.DraftMax)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		list = append(list, s.shape(r))
	}
	return map[string]interface{}{
		"available": true, "list": list, "total": len(list), "max": s.cfg.Numbers.DraftMax,
	}, nil
}

// Get 草稿详情（归属校验）
func (s *DraftService) Get(userID, id int64) (map[string]interface{}, error) {
	if id <= 0 {
		return nil, response.Invalid("草稿 ID 不合法")
	}
	if !schema.HasTable(s.db, "draft") {
		return nil, response.Unavailable("草稿箱暂未开放（数据表待建）")
	}
	row, err := s.db.QueryOne(
		`SELECT id, draft_type, payload, created_at, updated_at FROM draft
         WHERE id = ? AND user_id = ?`+s.activeCond(), id, userID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("草稿不存在")
	}
	return s.shape(row), nil
}

// Create 新建草稿（每用户上限 100）
func (s *DraftService) Create(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	if !schema.HasTable(s.db, "draft") {
		return nil, response.Unavailable("草稿箱暂未开放（数据表待建）")
	}
	draftType, _ := toNumber(input["draftType"])
	if !(draftType == 1 || draftType == 2 || draftType == 3 || draftType == 4) {
		return nil, response.Invalid("draftType 不合法")
	}
	payload, err := s.normalizePayload(input["payload"])
	if err != nil {
		return nil, err
	}
	row, err := s.db.QueryOne("SELECT COUNT(*) c FROM draft WHERE user_id = ?"+s.activeCond(), userID)
	if err != nil {
		return nil, err
	}
	if store.ToInt(row["c"]) >= s.cfg.Numbers.DraftMax {
		return nil, response.Conflict("草稿箱最多保存 100 条，请先删除旧草稿", nil)
	}
	data, _ := json.Marshal(payload)
	res, err := s.db.Exec("INSERT INTO draft (user_id, draft_type, payload) VALUES (?, ?, ?)",
		userID, int(draftType), string(data))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// Update 更新草稿（draftType / payload 可选）
func (s *DraftService) Update(userID, id int64, input map[string]interface{}) (map[string]interface{}, error) {
	if id <= 0 {
		return nil, response.Invalid("草稿 ID 不合法")
	}
	if !schema.HasTable(s.db, "draft") {
		return nil, response.Unavailable("草稿箱暂未开放（数据表待建）")
	}
	row, err := s.db.QueryOne(
		"SELECT id, draft_type, payload FROM draft WHERE id = ? AND user_id = ?"+s.activeCond(), id, userID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("草稿不存在")
	}
	draftType := store.ToInt(row["draft_type"])
	if v, exists := input["draftType"]; exists {
		f, _ := toNumber(v)
		if !(f == 1 || f == 2 || f == 3 || f == 4) {
			return nil, response.Invalid("draftType 不合法")
		}
		draftType = int(f)
	}
	payload := row["payload"]
	if v, exists := input["payload"]; exists {
		p, err := s.normalizePayload(v)
		if err != nil {
			return nil, err
		}
		data, _ := json.Marshal(p)
		payload = string(data)
	}
	if _, err := s.db.Exec("UPDATE draft SET draft_type = ?, payload = ?, updated_at = NOW() WHERE id = ?",
		draftType, payload, id); err != nil {
		return nil, err
	}
	saved, err := s.db.QueryOne("SELECT updated_at FROM draft WHERE id = ?", id)
	if err != nil {
		return nil, err
	}
	var updated interface{}
	if saved != nil {
		updated = saved["updated_at"]
	}
	return map[string]interface{}{"id": id, "updated_at": updated}, nil
}

// Remove 删除草稿（软删除优先）
func (s *DraftService) Remove(userID, id int64) (map[string]interface{}, error) {
	if id <= 0 {
		return nil, response.Invalid("草稿 ID 不合法")
	}
	if !schema.HasTable(s.db, "draft") {
		return nil, response.Unavailable("草稿箱暂未开放（数据表待建）")
	}
	var res sql.Result
	var err error
	if schema.HasColumn(s.db, "draft", "deleted_at") {
		res, err = s.db.Exec("UPDATE draft SET deleted_at = NOW() WHERE id = ? AND user_id = ? AND deleted_at IS NULL", id, userID)
	} else {
		res, err = s.db.Exec("DELETE FROM draft WHERE id = ? AND user_id = ?", id, userID)
	}
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, response.NotFound("草稿不存在")
	}
	return map[string]interface{}{"id": id}, nil
}
