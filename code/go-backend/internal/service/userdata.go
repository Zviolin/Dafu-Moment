// Package service · 用户数据（收藏 / 收藏分组 / 点位提交 / 举报），对应 Node 版 user-data.service.js。
package service

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

var rePhone = regexp.MustCompile(`^1\d{10}$`)

// UserDataService 用户数据服务
type UserDataService struct {
	db  *store.DB
	cfg *config.Config
}

// NewUserDataService 构造
func NewUserDataService(db *store.DB, cfg *config.Config) *UserDataService {
	return &UserDataService{db: db, cfg: cfg}
}

// SetFavorite 设置/取消收藏（listType nil → 取消）
func (s *UserDataService) SetFavorite(userID int64, subjectType float64, subjectID float64, listType, groupID *float64) (map[string]interface{}, error) {
	if !oneOfInts(subjectType, 0, 1, 2) {
		return nil, response.Invalid("subjectType 不合法")
	}
	if listType == nil {
		_, err := s.db.Exec("DELETE FROM favorite WHERE user_id = ? AND subject_type = ? AND subject_id = ?",
			userID, int(subjectType), int64(subjectID))
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{"listType": nil}, nil
	}
	lt := int(*listType)
	if lt != 0 && lt != 1 && lt != 2 {
		return nil, response.Invalid("listType 仅支持 0（想吃）/ 1（常吃）/ 2（自定义分组）")
	}
	var group interface{}
	if lt == 2 {
		if groupID == nil || !isInt(*groupID) || *groupID <= 0 {
			return nil, response.Invalid("自定义分组收藏必须指定分组")
		}
		gid := int64(*groupID)
		g, err := s.db.QueryOne("SELECT id, user_id FROM favorite_group WHERE id = ?", gid)
		if err != nil {
			return nil, err
		}
		if g == nil {
			return nil, response.NotFound("收藏分组不存在")
		}
		if store.ToInt(g["user_id"]) != int(userID) {
			return nil, response.Forbidden("收藏分组不属于当前用户")
		}
		group = gid
	} else if groupID != nil {
		return nil, response.Invalid("仅自定义分组收藏可指定分组")
	}

	_, err := s.db.Exec(
		`INSERT INTO favorite (user_id, subject_type, subject_id, list_type, group_id) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE list_type = VALUES(list_type), group_id = VALUES(group_id)`,
		userID, int(subjectType), int64(subjectID), lt, group)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"listType": lt, "groupId": group}, nil
}

// MyFavorites 我的收藏列表（带对象名、均分与分组名）
func (s *UserDataService) MyFavorites(userID int64, listType, groupID string) ([]store.Row, error) {
	cond := []string{"f.user_id = ?"}
	params := []interface{}{userID}
	if listType != "" {
		lt, err := parseFloatStrict(listType)
		if err != nil || !oneOfInts(lt, 0, 1, 2) {
			return nil, response.Invalid("listType 不合法")
		}
		cond = append(cond, "f.list_type = ?")
		params = append(params, int(lt))
	}
	if groupID != "" {
		gid, err := parseFloatStrict(groupID)
		if err != nil || !isInt(gid) || gid <= 0 {
			return nil, response.Invalid("groupId 不合法")
		}
		cond = append(cond, "f.group_id = ?")
		params = append(params, int64(gid))
	}
	return s.db.Query(
		`SELECT f.*, g.group_name,
            CASE f.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = f.subject_id)
                                WHEN 1 THEN (SELECT name FROM station WHERE id = f.subject_id)
                                ELSE (SELECT name FROM canteen WHERE id = f.subject_id) END AS subject_name,
            CASE f.subject_type WHEN 0 THEN (SELECT cover_object_key FROM dish WHERE id = f.subject_id)
                                WHEN 1 THEN (SELECT cover_object_key FROM station WHERE id = f.subject_id)
                                ELSE (SELECT cover_object_key FROM canteen WHERE id = f.subject_id) END AS subject_cover,
            sm.rating_avg, sm.review_count
         FROM favorite f
         LEFT JOIN favorite_group g ON g.id = f.group_id
         LEFT JOIN review_summary sm ON sm.subject_type = f.subject_type AND sm.subject_id = f.subject_id
         WHERE `+strings.Join(cond, " AND ")+` ORDER BY f.created_at DESC`, params...)
}

// FavoriteStatus 是否已收藏
func (s *UserDataService) FavoriteStatus(userID int64, subjectType, subjectID string) (map[string]interface{}, error) {
	st, err := parseFloatStrict(subjectType)
	if err != nil || !oneOfInts(st, 0, 1, 2) {
		return nil, response.Invalid("targetType 不合法")
	}
	si, err := parseFloatStrict(subjectID)
	if err != nil || !isInt(si) || si <= 0 {
		return nil, response.Invalid("targetId 不合法")
	}
	row, err := s.db.QueryOne(
		"SELECT 1 AS favored FROM favorite WHERE user_id = ? AND subject_type = ? AND subject_id = ?",
		userID, int(st), int64(si))
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"favored": row != nil}, nil
}

// UnsetFavorite 显式取消收藏（目标不存在或未收藏均 404）
func (s *UserDataService) UnsetFavorite(userID int64, subjectType, subjectID string) (map[string]interface{}, error) {
	st, err := parseFloatStrict(subjectType)
	if err != nil || !oneOfInts(st, 0, 1, 2) {
		return nil, response.Invalid("targetType 不合法")
	}
	si, err := parseFloatStrict(subjectID)
	if err != nil || !isInt(si) || si <= 0 {
		return nil, response.Invalid("targetId 不合法")
	}
	if err := s.assertFavoriteTarget(int(st), int64(si)); err != nil {
		return nil, err
	}
	res, err := s.db.Exec("DELETE FROM favorite WHERE user_id = ? AND subject_type = ? AND subject_id = ?",
		userID, int(st), int64(si))
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, response.NotFound("未收藏该对象")
	}
	return map[string]interface{}{"favored": false}, nil
}

func (s *UserDataService) assertFavoriteTarget(subjectType int, subjectID int64) error {
	var row store.Row
	var err error
	switch subjectType {
	case 0:
		row, err = s.db.QueryOne("SELECT id FROM dish WHERE id = ? AND status = 0", subjectID)
		if err == nil && row == nil {
			return response.NotFound("菜品不存在或已下架")
		}
	case 1:
		row, err = s.db.QueryOne("SELECT id FROM station WHERE id = ? AND status < 2", subjectID)
		if err == nil && row == nil {
			return response.NotFound("档口不存在或已下架")
		}
	default:
		row, err = s.db.QueryOne("SELECT id FROM canteen WHERE id = ? AND enabled = 1", subjectID)
		if err == nil && row == nil {
			return response.NotFound("点位不存在或已下架")
		}
	}
	return err
}

/* ---------------- 收藏分组 ---------------- */

// ListFavoriteGroups 我的分组列表（带每组收藏数）
func (s *UserDataService) ListFavoriteGroups(userID int64) ([]store.Row, error) {
	return s.db.Query(
		`SELECT g.id, g.group_name, g.created_at,
                (SELECT COUNT(*) FROM favorite f WHERE f.group_id = g.id) AS fav_count
         FROM favorite_group g WHERE g.user_id = ? ORDER BY g.id ASC`, userID)
}

// CreateFavoriteGroup 新建分组（上限 20；同名 409）
func (s *UserDataService) CreateFavoriteGroup(userID int64, name string) (map[string]interface{}, error) {
	n, err := s.assertGroupName(name)
	if err != nil {
		return nil, err
	}
	cnt, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM favorite_group WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}
	if store.ToInt(cnt["n"]) >= s.cfg.Numbers.FavoriteGroupMax {
		return nil, response.Invalid(fmt.Sprintf("分组最多 %d 个", s.cfg.Numbers.FavoriteGroupMax))
	}
	res, err := s.db.Exec("INSERT INTO favorite_group (user_id, group_name) VALUES (?, ?)", userID, n)
	if err != nil {
		if isDuplicateKey(err) {
			return nil, response.Conflict("分组名已存在", nil)
		}
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id, "groupName": n}, nil
}

// RenameFavoriteGroup 改名（仅本人，越权按 404）
func (s *UserDataService) RenameFavoriteGroup(userID, groupID int64, name string) (map[string]interface{}, error) {
	g, err := s.db.QueryOne("SELECT id, user_id FROM favorite_group WHERE id = ?", groupID)
	if err != nil {
		return nil, err
	}
	if g == nil || store.ToInt(g["user_id"]) != int(userID) {
		return nil, response.NotFound("分组不存在")
	}
	n, err := s.assertGroupName(name)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec("UPDATE favorite_group SET group_name = ? WHERE id = ?", n, groupID); err != nil {
		if isDuplicateKey(err) {
			return nil, response.Conflict("分组名已存在", nil)
		}
		return nil, err
	}
	return map[string]interface{}{"id": groupID, "groupName": n}, nil
}

// DeleteFavoriteGroup 删除分组：组内收藏回落「想吃」
func (s *UserDataService) DeleteFavoriteGroup(ctx context.Context, userID, groupID int64) (map[string]interface{}, error) {
	g, err := s.db.QueryOne("SELECT id, user_id FROM favorite_group WHERE id = ?", groupID)
	if err != nil {
		return nil, err
	}
	if g == nil || store.ToInt(g["user_id"]) != int(userID) {
		return nil, response.NotFound("分组不存在")
	}
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE favorite SET list_type = 0, group_id = NULL WHERE group_id = ? AND user_id = ?", groupID, userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM favorite_group WHERE id = ?", groupID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{"deleted": true}, nil
}

func (s *UserDataService) assertGroupName(name string) (string, error) {
	n := strings.TrimSpace(name)
	l := utf8.RuneCountInString(n)
	maxLen := 32
	if l < 1 || l > maxLen {
		return "", response.Invalid(fmt.Sprintf("分组名需 1-%d 字", maxLen))
	}
	if n == "想吃" || n == "常吃" {
		return "", response.Invalid("「想吃」「常吃」为内置分组，请换个名字")
	}
	return n, nil
}

/* ---------------- 点位提交 / 举报 ---------------- */

// CreatePointSubmit 点位提交（新点位/档口/菜品/入驻申请）
func (s *UserDataService) CreatePointSubmit(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	st, ok := toNumber(input["submitType"])
	if !ok || !oneOfInts(st, 0, 1, 2, 3, 4) {
		return nil, response.Invalid("submitType 不合法")
	}
	submitType := int(st)
	raw, _ := input["payload"].(map[string]interface{})
	if raw == nil {
		raw = map[string]interface{}{}
	}

	var targetID interface{}
	if v, exists := input["targetId"]; exists && v != nil && v != "" {
		f, ok := toNumber(v)
		if !ok {
			return nil, response.Invalid("targetId 不合法")
		}
		targetID = int64(f)
	}

	var payload map[string]interface{}
	switch submitType {
	case 0:
		name := strings.TrimSpace(str(raw["name"]))
		if l := utf8.RuneCountInString(name); l < 1 || l > 64 {
			return nil, response.Invalid("点位名称需 1-64 字")
		}
		typ := 0.0
		if v, exists := raw["type"]; exists && v != nil && v != "" {
			f, ok := toNumber(v)
			if !ok {
				return nil, response.Invalid("点位类型不合法")
			}
			typ = f
		}
		if !oneOfInts(typ, 0, 1, 2, 3, 4) {
			return nil, response.Invalid("点位类型不合法")
		}
		location := ""
		if v, exists := raw["location"]; exists && v != nil {
			location = str(v)
		}
		if utf8.RuneCountInString(location) > 128 {
			return nil, response.Invalid("位置描述不能超过 128 字")
		}
		var avgPrice interface{}
		if v, exists := raw["avgPrice"]; exists && v != nil && v != "" {
			f, ok := toNumber(v)
			if !ok || f < 0 || f > 999 {
				return nil, response.Invalid("人均消费需为 0-999 的数字")
			}
			avgPrice = f
		}
		payload = map[string]interface{}{
			"name": name, "type": int(typ), "location": truncateRunes(location, 128), "avgPrice": avgPrice,
			"bizStatus": truncateRunes(str(raw["bizStatus"]), 16), "detail": truncateRunes(str(raw["detail"]), 300),
		}
	case 1:
		tid, ok := asPositiveInt(targetID)
		if !ok {
			return nil, response.Invalid("缺少挂靠点位")
		}
		c, err := s.db.QueryOne("SELECT id FROM canteen WHERE id = ? AND enabled = 1", tid)
		if err != nil {
			return nil, err
		}
		if c == nil {
			return nil, response.NotFound("挂靠点位不存在或已下架")
		}
		name := strings.TrimSpace(str(raw["name"]))
		if l := utf8.RuneCountInString(name); l < 1 || l > 64 {
			return nil, response.Invalid("档口名称需 1-64 字")
		}
		payload = map[string]interface{}{
			"name": name, "category": truncateRunes(strings.TrimSpace(str(raw["category"])), 32),
			"detail": truncateRunes(str(raw["detail"]), 300),
		}
	case 2:
		tid, ok := asPositiveInt(targetID)
		if !ok {
			return nil, response.Invalid("缺少挂靠档口")
		}
		stRow, err := s.db.QueryOne("SELECT id FROM station WHERE id = ? AND status < 2", tid)
		if err != nil {
			return nil, err
		}
		if stRow == nil {
			return nil, response.NotFound("挂靠档口不存在或已下架")
		}
		name := strings.TrimSpace(str(raw["name"]))
		if l := utf8.RuneCountInString(name); l < 1 || l > 64 {
			return nil, response.Invalid("菜品名称需 1-64 字")
		}
		var price interface{}
		if v, exists := raw["price"]; exists && v != nil && v != "" {
			f, ok := toNumber(v)
			if !ok || f < 0 {
				return nil, response.Invalid("价格需为不小于 0 的数字")
			}
			price = f
		}
		payload = map[string]interface{}{
			"name": name, "price": price,
			"tasteTags": truncateRunes(str(raw["tasteTags"]), 128), "tabooTags": truncateRunes(str(raw["tabooTags"]), 128),
			"detail": truncateRunes(str(raw["detail"]), 300),
		}
	case 4:
		name := strings.TrimSpace(str(raw["name"]))
		if l := utf8.RuneCountInString(name); l < 1 || l > 64 {
			return nil, response.Invalid("纠错对象名称需 1-64 字")
		}
		location := truncateRunes(strings.TrimSpace(str(raw["location"])), 128)
		detail := truncateRunes(strings.TrimSpace(str(raw["detail"])), 300)
		if detail == "" {
			return nil, response.Invalid("请填写纠错说明")
		}
		payload = map[string]interface{}{"name": name, "location": location, "detail": detail}
	default: // 3 档口入驻
		name := strings.TrimSpace(str(raw["name"]))
		if l := utf8.RuneCountInString(name); l < 1 || l > 64 {
			return nil, response.Invalid("档口名称需 1-64 字")
		}
		contact := strings.TrimSpace(str(raw["contact"]))
		if l := utf8.RuneCountInString(contact); l < 1 || l > 32 {
			return nil, response.Invalid("联系人需 1-32 字")
		}
		phone := strings.TrimSpace(str(raw["phone"]))
		if !rePhone.MatchString(phone) {
			return nil, response.Invalid("请输入 11 位手机号")
		}
		payload = map[string]interface{}{
			"name": name, "contact": contact, "phone": phone,
			"position": truncateRunes(strings.TrimSpace(str(raw["position"])), 128),
			"intro":    truncateRunes(strings.TrimSpace(str(raw["intro"])), 300),
		}
	}

	payloadJSON, _ := json.Marshal(payload)
	res, err := s.db.Exec(
		"INSERT INTO point_submit (submitter_id, submit_type, target_id, payload) VALUES (?, ?, ?, ?)",
		userID, submitType, targetID, string(payloadJSON))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// CreateReport 提交举报（同对象同人 open 去重）
func (s *UserDataService) CreateReport(userID int64, input map[string]interface{}) error {
	st, ok := toNumber(input["subjectType"])
	if !ok || !oneOfInts(st, 0, 1, 2) {
		return response.Invalid("subjectType 不合法")
	}
	reason, ok := toNumber(input["reason"])
	if !ok || !isInt(reason) || reason < 1 || reason > 5 {
		return response.Invalid("请选择举报理由")
	}
	subjectID, _ := toNumber(input["subjectId"])
	dup, err := s.db.QueryOne(
		"SELECT id FROM report WHERE reporter_id = ? AND subject_type = ? AND subject_id = ? AND status = 'open'",
		userID, int(st), int64(subjectID))
	if err != nil {
		return err
	}
	if dup != nil {
		return response.Conflict("该内容已在处理中，请勿重复举报", nil)
	}
	_, err = s.db.Exec(
		"INSERT INTO report (reporter_id, subject_type, subject_id, reason, detail) VALUES (?, ?, ?, ?, ?)",
		userID, int(st), int64(subjectID), int(reason), truncateRunes(str(input["detail"]), 300))
	return err
}

// MyPointSubmits 我的点位提交记录
func (s *UserDataService) MyPointSubmits(userID int64, page, size int) (map[string]interface{}, error) {
	total, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM point_submit WHERE submitter_id = ?", userID)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT id, submit_type, target_id, payload, audit_status, audit_comment, created_at
         FROM point_submit WHERE submitter_id = ?
         ORDER BY id DESC LIMIT ? OFFSET ?`, userID, size, (page-1)*size)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		item := make(map[string]interface{}, len(r)+1)
		for k, v := range r {
			item[k] = v
		}
		item["payload"] = parseJSONObject(r["payload"])
		list = append(list, item)
	}
	return map[string]interface{}{"list": list, "total": store.ToInt(total["n"]), "page": page, "size": size}, nil
}

// MyReports 我的举报记录
func (s *UserDataService) MyReports(userID int64, page, size int) (map[string]interface{}, error) {
	total, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM report WHERE reporter_id = ?", userID)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT rp.id, rp.subject_type, rp.subject_id, rp.reason, rp.detail, rp.status,
                rp.handled_at, rp.created_at, LEFT(r.content, 40) AS review_content
         FROM report rp LEFT JOIN review r ON r.id = rp.subject_id
         WHERE rp.reporter_id = ?
         ORDER BY rp.id DESC LIMIT ? OFFSET ?`, userID, size, (page-1)*size)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"list": rows, "total": store.ToInt(total["n"]), "page": page, "size": size}, nil
}

/* ---------------- 小工具 ---------------- */

func oneOfInts(f float64, vals ...int) bool {
	if !isInt(f) {
		return false
	}
	for _, v := range vals {
		if int(f) == v {
			return true
		}
	}
	return false
}

func isInt(f float64) bool {
	return !math.IsNaN(f) && f == math.Trunc(f)
}

func toNumber(v interface{}) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case string:
		f, err := parseFloatStrict(x)
		if err != nil {
			return 0, false
		}
		return f, true
	}
	return 0, false
}

func parseFloatStrict(s string) (float64, error) {
	return strconv.ParseFloat(strings.TrimSpace(s), 64)
}

func str(v interface{}) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case float64:
		return strconvFormat(x)
	}
	return ""
}

func strconvFormat(f float64) string {
	return strconv.FormatFloat(f, 'f', -1, 64)
}

func asPositiveInt(v interface{}) (int64, bool) {
	switch x := v.(type) {
	case int64:
		return x, x > 0
	case float64:
		return int64(x), isInt(x) && x > 0
	}
	return 0, false
}
