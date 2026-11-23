// Package service · 筛选配置后台维护（对应 Node 版 filter-option.service.js 的 admin 函数）：
// 筛选分组 / 关键词 / 常驻档位的增删改查。
package service

import (
	"math"
	"regexp"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// regexpGroupKey 分组标识白名单（2-16 位小写字母/数字/下划线）
var regexpGroupKey = regexp.MustCompile(`^[a-z][a-z0-9_]{1,15}$`)

/* ------------------------- 分组 ------------------------- */

type filterGroupRow struct {
	ID       interface{} `json:"id"`
	GroupKey string      `json:"groupKey"`
	Label    string      `json:"label"`
	Sort     interface{} `json:"sort"`
	Enabled  bool        `json:"enabled"`
}

// AllFilterGroups 全部分组（含停用），按排序号
func AllFilterGroups(db *store.DB) []filterGroupRow {
	rows, err := db.Query("SELECT id, group_key, label, sort, enabled FROM filter_group ORDER BY sort, id")
	if err == nil && len(rows) > 0 {
		out := make([]filterGroupRow, 0, len(rows))
		for _, r := range rows {
			out = append(out, filterGroupRow{
				ID: r["id"], GroupKey: asString(r["group_key"]), Label: asString(r["label"]),
				Sort: r["sort"], Enabled: store.ToInt(r["enabled"]) == 1,
			})
		}
		return out
	}
	out := make([]filterGroupRow, 0, len(defaultFilterGroups))
	for _, g := range defaultFilterGroups {
		out = append(out, filterGroupRow{ID: nil, GroupKey: g.GroupKey, Label: g.Label, Sort: g.Sort, Enabled: g.Enabled})
	}
	return out
}

func normalizeGroupInput(input map[string]interface{}) (string, string, int, bool, error) {
	key := strings.ToLower(strings.TrimSpace(asString(input["groupKey"])))
	if !regexpGroupKey.MatchString(key) {
		return "", "", 0, false, response.Invalid("分组标识需为 2-16 位小写字母 / 数字 / 下划线")
	}
	label := strings.TrimSpace(asString(input["label"]))
	if label == "" {
		return "", "", 0, false, response.Invalid("分组名称必填")
	}
	if len([]rune(label)) > 12 {
		return "", "", 0, false, response.Invalid("分组名称不超过 12 字")
	}
	sortN, ok := toNumber(input["sort"])
	if !ok || sortN != math.Trunc(sortN) || sortN < 0 || sortN > 999 {
		return "", "", 0, false, response.Invalid("排序号需为 0-999 的整数")
	}
	enabled := true
	if v, exists := input["enabled"]; exists {
		enabled = truthyVal(v)
	}
	return key, label, int(sortN), enabled, nil
}

// CreateFilterGroup 后台新增分组
func CreateFilterGroup(db *store.DB, input map[string]interface{}) (map[string]interface{}, error) {
	key, label, sortN, enabled, err := normalizeGroupInput(input)
	if err != nil {
		return nil, err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_group WHERE group_key = ?", key)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("已存在同名分组标识", nil)
	}
	res, err := db.Exec("INSERT INTO filter_group (group_key, label, sort, enabled) VALUES (?, ?, ?, ?)",
		key, label, sortN, b2i(enabled))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateFilterGroup 后台编辑分组（改标识时同步迁移该组关键词）
func UpdateFilterGroup(db *store.DB, id int64, input map[string]interface{}) error {
	row, err := db.QueryOne("SELECT id, group_key FROM filter_group WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("分组不存在")
	}
	key, label, sortN, enabled, err := normalizeGroupInput(input)
	if err != nil {
		return err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_group WHERE group_key = ? AND id <> ?", key, id)
	if err != nil {
		return err
	}
	if dup != nil {
		return response.Conflict("已存在同名分组标识", nil)
	}
	if _, err := db.Exec("UPDATE filter_group SET group_key = ?, label = ?, sort = ?, enabled = ? WHERE id = ?",
		key, label, sortN, b2i(enabled), id); err != nil {
		return err
	}
	oldKey := asString(row["group_key"])
	if oldKey != key {
		_, err = db.Exec("UPDATE filter_option SET group_key = ? WHERE group_key = ?", key, oldKey)
	}
	return err
}

// DeleteFilterGroup 后台删除分组（连同该组关键词）
func DeleteFilterGroup(db *store.DB, id int64) error {
	row, err := db.QueryOne("SELECT id, group_key FROM filter_group WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("分组不存在")
	}
	if _, err := db.Exec("DELETE FROM filter_option WHERE group_key = ?", row["group_key"]); err != nil {
		return err
	}
	_, err = db.Exec("DELETE FROM filter_group WHERE id = ?", id)
	return err
}

/* ------------------------- 关键词 ------------------------- */

type filterOptionRow struct {
	ID        interface{} `json:"id"`
	GroupKey  string      `json:"groupKey"`
	GroupName string      `json:"groupName"`
	Name      string      `json:"name"`
	Sort      interface{} `json:"sort"`
	Enabled   bool        `json:"enabled"`
}

// AllFilterOptions 后台列表：全部关键词（含停用）
func AllFilterOptions(db *store.DB) ([]filterOptionRow, error) {
	groups := AllFilterGroups(db)
	nameOf := map[string]string{}
	for _, g := range groups {
		nameOf[g.GroupKey] = g.Label
	}
	rows, err := db.Query("SELECT id, group_key, name, sort, enabled FROM filter_option ORDER BY group_key, sort, id")
	if err != nil {
		return nil, err
	}
	out := make([]filterOptionRow, 0, len(rows))
	for _, r := range rows {
		key := asString(r["group_key"])
		name := nameOf[key]
		if name == "" {
			name = key
		}
		out = append(out, filterOptionRow{
			ID: r["id"], GroupKey: key, GroupName: name, Name: asString(r["name"]),
			Sort: r["sort"], Enabled: store.ToInt(r["enabled"]) == 1,
		})
	}
	return out, nil
}

func normalizeOptionInput(db *store.DB, input map[string]interface{}) (string, string, int, bool, error) {
	key := asString(input["groupKey"])
	found := false
	for _, g := range AllFilterGroups(db) {
		if g.GroupKey == key {
			found = true
			break
		}
	}
	if !found {
		return "", "", 0, false, response.Invalid("分组不存在，请先在「筛选分组」中创建")
	}
	name := strings.TrimSpace(asString(input["name"]))
	if name == "" {
		return "", "", 0, false, response.Invalid("关键词必填")
	}
	if len([]rune(name)) > 20 {
		return "", "", 0, false, response.Invalid("关键词不超过 20 字")
	}
	sortN, ok := toNumber(input["sort"])
	if !ok || sortN != math.Trunc(sortN) || sortN < 0 || sortN > 999 {
		return "", "", 0, false, response.Invalid("排序号需为 0-999 的整数")
	}
	enabled := true
	if v, exists := input["enabled"]; exists {
		enabled = truthyVal(v)
	}
	return key, name, int(sortN), enabled, nil
}

// CreateFilterOption 后台新增筛选关键词
func CreateFilterOption(db *store.DB, input map[string]interface{}) (map[string]interface{}, error) {
	key, name, sortN, enabled, err := normalizeOptionInput(db, input)
	if err != nil {
		return nil, err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_option WHERE group_key = ? AND name = ?", key, name)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("该分组下已存在同名关键词", nil)
	}
	res, err := db.Exec("INSERT INTO filter_option (group_key, name, sort, enabled) VALUES (?, ?, ?, ?)",
		key, name, sortN, b2i(enabled))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateFilterOption 后台编辑筛选关键词
func UpdateFilterOption(db *store.DB, id int64, input map[string]interface{}) error {
	row, err := db.QueryOne("SELECT id FROM filter_option WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("关键词不存在")
	}
	key, name, sortN, enabled, err := normalizeOptionInput(db, input)
	if err != nil {
		return err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_option WHERE group_key = ? AND name = ? AND id <> ?", key, name, id)
	if err != nil {
		return err
	}
	if dup != nil {
		return response.Conflict("该分组下已存在同名关键词", nil)
	}
	_, err = db.Exec("UPDATE filter_option SET group_key = ?, name = ?, sort = ?, enabled = ? WHERE id = ?",
		key, name, sortN, b2i(enabled), id)
	return err
}

// DeleteFilterOption 后台删除筛选关键词
func DeleteFilterOption(db *store.DB, id int64) error {
	_, err := db.Exec("DELETE FROM filter_option WHERE id = ?", id)
	return err
}

/* ------------------------- 常驻档位 ------------------------- */

type filterPresetRow struct {
	ID      interface{} `json:"id"`
	Kind    string      `json:"kind"`
	Label   string      `json:"label"`
	Lo      interface{} `json:"lo"`
	Hi      interface{} `json:"hi"`
	Sort    interface{} `json:"sort"`
	Enabled bool        `json:"enabled"`
}

// AllFilterPresets 全部常驻档位（含停用），按类型 / 排序号
func AllFilterPresets(db *store.DB) []filterPresetRow {
	rows, err := db.Query("SELECT id, kind, label, lo, hi, sort, enabled FROM filter_preset ORDER BY kind, sort, id")
	if err == nil && len(rows) > 0 {
		out := make([]filterPresetRow, 0, len(rows))
		for _, r := range rows {
			var lo, hi interface{}
			if r["lo"] != nil {
				lo = asFloat(r["lo"])
			}
			if r["hi"] != nil {
				hi = asFloat(r["hi"])
			}
			out = append(out, filterPresetRow{
				ID: r["id"], Kind: asString(r["kind"]), Label: asString(r["label"]),
				Lo: lo, Hi: hi, Sort: r["sort"], Enabled: store.ToInt(r["enabled"]) == 1,
			})
		}
		return out
	}
	fallback := append(append([]presetItem{}, defaultPricePresets...), defaultRatingPresets...)
	out := make([]filterPresetRow, 0, len(fallback))
	for _, p := range fallback {
		var lo, hi interface{}
		if p.Lo != nil {
			lo = *p.Lo
		}
		if p.Hi != nil {
			hi = *p.Hi
		}
		out = append(out, filterPresetRow{ID: nil, Kind: p.Kind, Label: p.Label, Lo: lo, Hi: hi, Sort: p.Sort, Enabled: true})
	}
	return out
}

func normalizePresetInput(input map[string]interface{}) (string, string, interface{}, interface{}, int, bool, error) {
	kind := strings.TrimSpace(asString(input["kind"]))
	if kind != "price" && kind != "rating" {
		return "", "", nil, nil, 0, false, response.Invalid("档位类型仅支持 price（人均）/ rating（评分）")
	}
	label := strings.TrimSpace(asString(input["label"]))
	if label == "" {
		return "", "", nil, nil, 0, false, response.Invalid("档位文案必填")
	}
	if len([]rune(label)) > 20 {
		return "", "", nil, nil, 0, false, response.Invalid("档位文案不超过 20 字")
	}
	lo, loOK := presetBound(input["lo"])
	hi, hiOK := presetBound(input["hi"])
	if !loOK {
		return "", "", nil, nil, 0, false, response.Invalid("下限需为数字")
	}
	if !hiOK {
		return "", "", nil, nil, 0, false, response.Invalid("上限需为数字")
	}
	loF, hiF := -1.0, -1.0
	if lo != nil {
		loF = lo.(float64)
	}
	if hi != nil {
		hiF = hi.(float64)
	}
	if lo != nil && hi != nil && loF > hiF {
		return "", "", nil, nil, 0, false, response.Invalid("下限不能大于上限")
	}
	if kind == "rating" && lo == nil {
		return "", "", nil, nil, 0, false, response.Invalid("评分档位需填写最低分")
	}
	if kind == "rating" && (loF < 0 || loF > 5) {
		return "", "", nil, nil, 0, false, response.Invalid("评分档位的最低分需在 0-5 之间")
	}
	if kind == "price" && lo != nil && (loF < 0 || loF > 9999) {
		return "", "", nil, nil, 0, false, response.Invalid("人均下限需在 0-9999 之间")
	}
	if kind == "price" && hi != nil && (hiF < 0 || hiF > 9999) {
		return "", "", nil, nil, 0, false, response.Invalid("人均上限需在 0-9999 之间")
	}
	sortN, ok := toNumber(input["sort"])
	if !ok || sortN != math.Trunc(sortN) || sortN < 0 || sortN > 999 {
		return "", "", nil, nil, 0, false, response.Invalid("排序号需为 0-999 的整数")
	}
	enabled := true
	if v, exists := input["enabled"]; exists {
		enabled = truthyVal(v)
	}
	return kind, label, lo, hi, int(sortN), enabled, nil
}

// presetBound 解析档位边界：空 → nil；非法数字 → ok=false
func presetBound(v interface{}) (interface{}, bool) {
	if v == nil {
		return nil, true
	}
	if str, ok := v.(string); ok && strings.TrimSpace(str) == "" {
		return nil, true
	}
	n, ok := toNumber(v)
	if !ok || math.IsNaN(n) || math.IsInf(n, 0) {
		return nil, false
	}
	return n, true
}

// CreateFilterPreset 后台新增常驻档位
func CreateFilterPreset(db *store.DB, input map[string]interface{}) (map[string]interface{}, error) {
	kind, label, lo, hi, sortN, enabled, err := normalizePresetInput(input)
	if err != nil {
		return nil, err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_preset WHERE kind = ? AND label = ?", kind, label)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("同类型下已存在同名档位", nil)
	}
	res, err := db.Exec("INSERT INTO filter_preset (kind, label, lo, hi, sort, enabled) VALUES (?, ?, ?, ?, ?, ?)",
		kind, label, lo, hi, sortN, b2i(enabled))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateFilterPreset 后台编辑常驻档位
func UpdateFilterPreset(db *store.DB, id int64, input map[string]interface{}) error {
	row, err := db.QueryOne("SELECT id FROM filter_preset WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("档位不存在")
	}
	kind, label, lo, hi, sortN, enabled, err := normalizePresetInput(input)
	if err != nil {
		return err
	}
	dup, err := db.QueryOne("SELECT id FROM filter_preset WHERE kind = ? AND label = ? AND id <> ?", kind, label, id)
	if err != nil {
		return err
	}
	if dup != nil {
		return response.Conflict("同类型下已存在同名档位", nil)
	}
	_, err = db.Exec("UPDATE filter_preset SET kind = ?, label = ?, lo = ?, hi = ?, sort = ?, enabled = ? WHERE id = ?",
		kind, label, lo, hi, sortN, b2i(enabled), id)
	return err
}

// DeleteFilterPreset 后台删除常驻档位
func DeleteFilterPreset(db *store.DB, id int64) error {
	_, err := db.Exec("DELETE FROM filter_preset WHERE id = ?", id)
	return err
}
