// Package service · 隐私设置（对应 Node 版 settings.service.js 的 get/update privacy）。
package service

import (
	"context"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// privacyFields 可读写字段（顺序与 Node 的 DEFAULTS 一致）
var privacyFields = []string{
	"behavior_analysis_allowed", "notification_enabled", "matching_allowed",
	"diet_authorized", "show_reviews", "show_checkins", "show_posts",
}

// GetPrivacy 读取用户隐私设置（无记录返回缺省值）
func GetPrivacy(db *store.DB, userID int64) map[string]interface{} {
	result := make(map[string]interface{}, len(privacyDefaults)+2)
	for k, v := range privacyDefaults {
		result[k] = v
	}
	result["available"] = false
	result["persisted"] = false
	if !schema.HasTable(db, "privacy_setting") {
		return result
	}
	result["available"] = true
	row, err := db.QueryOne("SELECT * FROM privacy_setting WHERE user_id = ?", userID)
	if err != nil || row == nil {
		return result
	}
	for _, key := range privacyFields {
		if v, ok := row[key]; ok && v != nil {
			if store.ToInt(v) == 1 {
				result[key] = 1
			} else {
				result[key] = 0
			}
		}
	}
	result["persisted"] = true
	return result
}

// UpdatePrivacy 更新隐私设置（部分字段）
func UpdatePrivacy(db *store.DB, userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	if !schema.HasTable(db, "privacy_setting") {
		return nil, response.Unavailable("隐私设置暂未开放（数据表待建）")
	}
	updates := map[string]int{}
	for _, key := range privacyFields {
		v, exists := input[key]
		if !exists {
			continue
		}
		b, ok := boolish(v)
		if !ok {
			return nil, response.Invalid(key + " 需为布尔值")
		}
		if b {
			updates[key] = 1
		} else {
			updates[key] = 0
		}
	}
	if len(updates) == 0 {
		return nil, response.Invalid("请至少提交一项隐私设置")
	}

	cols := make([]string, 0, len(updates))
	for key := range updates {
		if schema.HasColumn(db, "privacy_setting", key) {
			cols = append(cols, key)
		}
	}
	if len(cols) == 0 {
		return nil, response.Invalid("当前数据表未包含可更新的隐私字段")
	}

	existing, err := db.QueryOne("SELECT * FROM privacy_setting WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		sets := make([]string, 0, len(cols))
		args := make([]interface{}, 0, len(cols)+1)
		for _, c := range cols {
			sets = append(sets, c+" = ?")
			args = append(args, updates[c])
		}
		args = append(args, existing["id"])
		if _, err := db.Exec("UPDATE privacy_setting SET "+joinStrings(sets, ", ")+" WHERE id = ?", args...); err != nil {
			return nil, err
		}
	} else {
		names := append([]string{"user_id"}, cols...)
		holes := make([]string, len(names))
		args := make([]interface{}, 0, len(names))
		args = append(args, userID)
		for _, c := range cols {
			args = append(args, updates[c])
		}
		for i := range names {
			holes[i] = "?"
		}
		if _, err := db.Exec("INSERT INTO privacy_setting ("+joinStrings(names, ", ")+") VALUES ("+joinStrings(holes, ", ")+")", args...); err != nil {
			return nil, err
		}
	}
	return GetPrivacy(db, userID), nil
}

// boolish 布尔或 0/1（与 Node 的 v === true || v === false || v === 0 || v === 1 一致）
func boolish(v interface{}) (bool, bool) {
	switch x := v.(type) {
	case bool:
		return x, true
	case float64:
		if x == 0 {
			return false, true
		}
		if x == 1 {
			return true, true
		}
	case int:
		if x == 0 {
			return false, true
		}
		if x == 1 {
			return true, true
		}
	case int64:
		if x == 0 {
			return false, true
		}
		if x == 1 {
			return true, true
		}
	}
	return false, false
}

func joinStrings(list []string, sep string) string {
	return strings.Join(list, sep)
}

/* ---------------- 个人数据导出 / 按范围删除 ---------------- */

var privacyScopes = []string{"journal", "checkin", "taste", "ai", "favorite", "notification"}

var scopeTables = map[string][]string{
	"journal":      {"journal"},
	"checkin":      {"check_in", "checkin"},
	"taste":        {"taste_profile"},
	"ai":           {"ai_conversation"},
	"favorite":     {"favorite"},
	"notification": {"notification"},
}

var scopeResultKey = map[string]string{
	"journal": "journal", "checkin": "checkIn", "taste": "taste",
	"ai": "ai", "favorite": "favorite", "notification": "notification",
}

func resolveScopeTable(db *store.DB, scope string) string {
	for _, name := range scopeTables[scope] {
		if schema.HasTable(db, name) {
			return name
		}
	}
	return ""
}

// parseScopes 解析导出范围：缺省/空/all → 全部
func parseScopes(raw interface{}) (map[string]bool, error) {
	set := map[string]bool{}
	var list []string
	switch x := raw.(type) {
	case nil:
		for _, s := range privacyScopes {
			set[s] = true
		}
		return set, nil
	case string:
		if strings.TrimSpace(x) == "" {
			for _, s := range privacyScopes {
				set[s] = true
			}
			return set, nil
		}
		list = strings.Split(x, ",")
	case []interface{}:
		for _, it := range x {
			list = append(list, asString(it))
		}
	}
	normalized := make([]string, 0, len(list))
	for _, s := range list {
		v := strings.ToLower(strings.TrimSpace(s))
		if v != "" {
			normalized = append(normalized, v)
		}
	}
	for _, s := range normalized {
		if s == "all" {
			for _, sc := range privacyScopes {
				set[sc] = true
			}
			return set, nil
		}
	}
	for _, s := range normalized {
		ok := false
		for _, sc := range privacyScopes {
			if sc == s {
				ok = true
				break
			}
		}
		if !ok {
			return nil, response.Invalid("scope 取值不合法：" + s)
		}
		set[s] = true
	}
	return set, nil
}

// ExportData 导出用户数据（不含密码、AI 密钥等凭据）
func ExportData(db *store.DB, userID int64, rawScope interface{}) (map[string]interface{}, error) {
	scopes, err := parseScopes(rawScope)
	if err != nil {
		return nil, err
	}
	u, err := db.QueryOne(
		`SELECT id, username, nickname, email, avatar, avatar_object_key,
                fzu_uid, fzu_name, fzu_verified, role, status, created_at, last_login_at
         FROM `+"`user`"+` WHERE id = ?`, userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, response.NotFound("用户不存在")
	}
	reviews, err := db.Query("SELECT * FROM review WHERE user_id = ? ORDER BY created_at DESC", userID)
	if err != nil {
		return nil, err
	}
	posts := []store.Row{}
	if schema.HasTable(db, "post") {
		posts, err = db.Query("SELECT * FROM post WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC", userID)
		if err != nil {
			return nil, err
		}
	}
	dietTable := ""
	if schema.HasTable(db, "dietary_profile") {
		dietTable = "dietary_profile"
	} else if schema.HasTable(db, "diet_profile") {
		dietTable = "diet_profile"
	}
	var dietProfile interface{}
	if dietTable != "" {
		row, err := db.QueryOne("SELECT * FROM `"+dietTable+"` WHERE user_id = ?", userID)
		if err != nil {
			return nil, err
		}
		if row != nil {
			dietProfile = row
		}
	}
	favorites, journals := []store.Row{}, []store.Row{}
	checkIns := []store.Row{}
	var tasteProfile interface{}
	aiConvs, notifications := []store.Row{}, []store.Row{}
	if scopes["favorite"] {
		if favorites, err = db.Query("SELECT * FROM favorite WHERE user_id = ? ORDER BY created_at DESC", userID); err != nil {
			return nil, err
		}
	}
	if scopes["journal"] {
		if journals, err = db.Query("SELECT * FROM journal WHERE user_id = ? ORDER BY date DESC, id DESC", userID); err != nil {
			return nil, err
		}
	}
	if scopes["checkin"] {
		if t := resolveScopeTable(db, "checkin"); t != "" {
			if checkIns, err = db.Query("SELECT * FROM `"+t+"` WHERE user_id = ? ORDER BY id DESC", userID); err != nil {
				return nil, err
			}
		}
	}
	if scopes["taste"] {
		if t := resolveScopeTable(db, "taste"); t != "" {
			row, err := db.QueryOne("SELECT * FROM `"+t+"` WHERE user_id = ?", userID)
			if err != nil {
				return nil, err
			}
			if row != nil {
				tasteProfile = row
			}
		}
	}
	if scopes["ai"] {
		if aiConvs, err = db.Query("SELECT * FROM ai_conversation WHERE user_id = ? ORDER BY id DESC", userID); err != nil {
			return nil, err
		}
	}
	if scopes["notification"] {
		if notifications, err = db.Query("SELECT * FROM notification WHERE user_id = ? ORDER BY created_at DESC", userID); err != nil {
			return nil, err
		}
	}
	uCopy := make(map[string]interface{}, len(u)+1)
	for k, v := range u {
		uCopy[k] = v
	}
	uCopy["fzu_verified"] = store.ToInt(u["fzu_verified"]) == 1
	return map[string]interface{}{
		"exportedAt":      timeNowISO(),
		"user":            uCopy,
		"reviews":         reviews,
		"posts":           posts,
		"favorites":       favorites,
		"journals":        journals,
		"checkIns":        checkIns,
		"dietProfile":     dietProfile,
		"tasteProfile":    tasteProfile,
		"aiConversations": aiConventionsOrEmpty(aiConvs),
		"notifications":   notifications,
	}, nil
}

func aiConventionsOrEmpty(rows []store.Row) []store.Row {
	if rows == nil {
		return []store.Row{}
	}
	return rows
}

// DeleteData 按范围删除个人数据（单事务）
func DeleteData(db *store.DB, userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	raw := input["scopes"]
	var list []string
	switch x := raw.(type) {
	case []interface{}:
		for _, it := range x {
			list = append(list, asString(it))
		}
	case string:
		list = strings.Split(x, ",")
	}
	normalized := make([]string, 0, len(list))
	for _, s := range list {
		v := strings.ToLower(strings.TrimSpace(s))
		if v != "" {
			normalized = append(normalized, v)
		}
	}
	if len(normalized) == 0 {
		return nil, response.Invalid("请选择要删除的数据范围")
	}
	if c, ok := input["confirm"].(bool); !ok || !c {
		return nil, response.Invalid("删除操作需明确确认")
	}
	scopeSet := map[string]bool{}
	all := false
	for _, s := range normalized {
		if s == "all" {
			all = true
		}
	}
	if all {
		for _, s := range privacyScopes {
			scopeSet[s] = true
		}
	} else {
		for _, s := range normalized {
			ok := false
			for _, sc := range privacyScopes {
				if sc == s {
					ok = true
					break
				}
			}
			if !ok {
				return nil, response.Invalid("scope 取值不合法：" + s)
			}
			scopeSet[s] = true
		}
	}
	deleted := map[string]int64{"journal": 0, "checkIn": 0, "taste": 0, "ai": 0, "favorite": 0, "notification": 0}
	targets := []struct{ Table, Key string }{}
	for _, scope := range privacyScopes {
		if !scopeSet[scope] {
			continue
		}
		if t := resolveScopeTable(db, scope); t != "" {
			targets = append(targets, struct{ Table, Key string }{t, scopeResultKey[scope]})
		}
	}
	tx, err := db.BeginTx(context.Background())
	if err != nil {
		return nil, err
	}
	for _, t := range targets {
		res, err := tx.ExecContext(context.Background(), "DELETE FROM `"+t.Table+"` WHERE user_id = ?", userID)
		if err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		n, _ := res.RowsAffected()
		deleted[t.Key] += n
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{"deleted": deleted}, nil
}
