// Package service · 管理后台（对应 Node 版 admin.service.js）：
// 审核队列 / 内容维护 / 举报处理 / 用户治理 / 敏感词 / 点位提交审核 / 看板。
package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/model"
	"github.com/dafu-shike/go-backend/internal/pkg/dfa"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// timeNowPlusDays 当前时间 + n 天（禁言到期，与 Node 的 new Date(Date.now()+days*86400000) 同口径）
func timeNowPlusDays(days int) time.Time {
	return time.Now().UTC().Add(time.Duration(days) * 24 * time.Hour)
}

// AdminService 管理后台服务（敏感词变更后重建 DFA）
type AdminService struct {
	db  *store.DB
	dfa *dfa.Dfa
}

// NewAdminService 构造
func NewAdminService(db *store.DB, d *dfa.Dfa) *AdminService {
	return &AdminService{db: db, dfa: d}
}

// DecodeJSONRows 将 MySQL JSON 列（驱动返回字符串）解析为对象/数组，
// 与 Node 版 mysql2 对 JSON 列的自动解析口径一致（后台原始行查询使用）。
func DecodeJSONRows(rows []store.Row, fields ...string) []store.Row {
	for _, row := range rows {
		for _, f := range fields {
			v, ok := row[f]
			if !ok || v == nil {
				continue
			}
			var raw []byte
			switch x := v.(type) {
			case string:
				raw = []byte(x)
			case []byte:
				raw = x
			default:
				continue
			}
			var decoded interface{}
			if json.Unmarshal(raw, &decoded) == nil {
				row[f] = decoded
			}
		}
	}
	return rows
}

/* ---------------- 审核队列 ---------------- */

// AuditList 待审队列（status=1）
func (s *AdminService) AuditList(page int) (map[string]interface{}, error) {
	if page < 1 {
		page = 1
	}
	const pageSize = 20
	total, err := s.db.QueryOne("SELECT COUNT(*) c FROM review WHERE status = 1")
	if err != nil {
		return nil, err
	}
	list, err := s.db.Query(
		"SELECT r.id, r.user_id, r.subject_type, r.subject_id, r.overall_score, r.dimension_scores,\n"+
			"        r.content, r.tags, r.status_reason, r.created_at, u.nickname,\n"+
			"        CASE r.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)\n"+
			"                            WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)\n"+
			"                            ELSE (SELECT name FROM canteen WHERE id = r.subject_id) END AS subject_name,\n"+
			"        (SELECT GROUP_CONCAT(object_key) FROM review_image WHERE review_id = r.id) AS images\n"+
			" FROM review r JOIN `user` u ON u.id = r.user_id\n"+
			" WHERE r.status = 1 ORDER BY r.created_at ASC LIMIT ? OFFSET ?",
		pageSize, (page-1)*pageSize)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"list": DecodeJSONRows(list, "dimension_scores"), "total": store.ToInt(total["c"]), "page": page, "pageSize": pageSize,
	}, nil
}

// AuditHandle 审核处置（pass/fold/ban → 重算 + 通知）
func (s *AdminService) AuditHandle(reviewID int64, input map[string]interface{}) (map[string]interface{}, error) {
	action := asString(input["action"])
	if action != "pass" && action != "fold" && action != "ban" {
		return nil, response.Invalid("action 不合法")
	}
	reason := strings.TrimSpace(asString(input["reason"]))
	if reason == "" {
		return nil, response.Invalid("处置理由必填")
	}
	review, err := s.db.QueryOne("SELECT * FROM review WHERE id = ?", reviewID)
	if err != nil {
		return nil, err
	}
	if review == nil {
		return nil, response.NotFound("评价不存在")
	}
	cur := store.ToInt(review["status"])
	if cur != 1 && cur != 2 {
		return nil, response.Conflict("该评价不在待审状态", nil)
	}
	statusMap := map[string]int{"pass": 0, "fold": 2, "ban": 3}
	newStatus := statusMap[action]
	wasVisible := cur == 0
	if _, err := s.db.Exec(
		"UPDATE review SET status = ?, status_reason = ?, updated_at = NOW() WHERE id = ?",
		newStatus, reason, reviewID); err != nil {
		return nil, err
	}
	if wasVisible || newStatus == 0 {
		if err := Recalc(s.db, store.ToInt(review["subject_type"]), store.ToInt(review["subject_id"])); err != nil {
			return nil, err
		}
	}
	actionText := map[string]string{
		"pass": "已通过审核并展示", "fold": "已被下架（不计入评分）", "ban": "已被屏蔽",
	}[action]
	content := truncateRunes(asString(review["content"]), 30)
	if err := CreateNotification(s.db, asInt64(review["user_id"]), "audit", "你的点评收到处置通知",
		"你的点评「"+content+"…」"+actionText+"。理由："+reason, "review", reviewID); err != nil {
		return nil, err
	}
	return map[string]interface{}{"status": newStatus}, nil
}

/* ---------------- 内容维护 ---------------- */

// numOrNull 可空数值化（null/空串/非有限数 → nil，供 COALESCE 更新）
func numOrNull(v interface{}) interface{} {
	if v == nil {
		return nil
	}
	if str, ok := v.(string); ok {
		if strings.TrimSpace(str) == "" {
			return nil
		}
	}
	f, ok := toNumber(v)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		return nil
	}
	return f
}

// normalizeTags 标签数组规范化（去空、≤16 字、最多 8 个）；非法/为空返回 nil
func normalizeTags(v interface{}) []string {
	list, ok := v.([]interface{})
	if !ok {
		if ss, ok2 := v.([]string); ok2 {
			list = make([]interface{}, 0, len(ss))
			for _, x := range ss {
				list = append(list, x)
			}
		} else {
			return nil
		}
	}
	tags := make([]string, 0, len(list))
	for _, it := range list {
		t := strings.TrimSpace(asString(it))
		if t != "" && len([]rune(t)) <= 16 {
			tags = append(tags, t)
		}
		if len(tags) >= 8 {
			break
		}
	}
	if len(tags) == 0 {
		return nil
	}
	return tags
}

// present 值是否“已传”：nil / 空串视为未传（数字与布尔（含 0/false）视为已传，与 Node 的 !== ” 口径一致）
func present(v interface{}) bool {
	if v == nil {
		return false
	}
	if s, ok := v.(string); ok {
		return strings.TrimSpace(s) != ""
	}
	return true
}

// CreateCanteen 新增食堂（未传坐标落在图书馆中心）
func (s *AdminService) CreateCanteen(actorID int64, input map[string]interface{}) (map[string]interface{}, error) {
	lat := numOrNull(input["lat"])
	lng := numOrNull(input["lng"])
	if lat == nil {
		lat = 26.0568
	}
	if lng == nil {
		lng = 119.1985
	}
	latF, lngF := asFloat(lat), asFloat(lng)
	if math.Abs(latF) > 90 || math.Abs(lngF) > 180 {
		return nil, response.Invalid("坐标不合法")
	}
	typ := 0
	if v := input["type"]; present(v) {
		n, ok := toNumber(v)
		if !ok {
			return nil, response.Invalid("点位类型不合法")
		}
		typ = int(n)
	}
	if typ < 0 || typ > 4 {
		return nil, response.Invalid("点位类型不合法")
	}
	campus := asString(input["campus"])
	if campus == "" {
		campus = "旗山校区"
	}
	var tagsJSON interface{}
	if tags := normalizeTags(input["tags"]); tags != nil {
		buf, _ := json.Marshal(tags)
		tagsJSON = string(buf)
	}
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	res, err := s.db.Exec(
		"INSERT INTO canteen (name, campus, location, type, avg_price, lat, lng, cover_object_key, tags, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		asString(input["name"]), campus, asString(input["location"]), typ, numOrNull(input["avgPrice"]),
		latF, lngF, cover, tagsJSON, actorID)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateCanteen 编辑食堂（COALESCE 语义：未传字段保持原值）
func (s *AdminService) UpdateCanteen(id int64, input map[string]interface{}) error {
	lat := numOrNull(input["lat"])
	lng := numOrNull(input["lng"])
	if (lat != nil && math.Abs(asFloat(lat)) > 90) || (lng != nil && math.Abs(asFloat(lng)) > 180) {
		return response.Invalid("坐标不合法")
	}
	var typ interface{}
	if v := input["type"]; present(v) {
		n, ok := toNumber(v)
		if !ok {
			return response.Invalid("点位类型不合法")
		}
		t := int(n)
		if t < 0 || t > 4 {
			return response.Invalid("点位类型不合法")
		}
		typ = t
	}
	var tagsJSON interface{}
	if tags := normalizeTags(input["tags"]); tags != nil {
		buf, _ := json.Marshal(tags)
		tagsJSON = string(buf)
	}
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	campus := asString(input["campus"])
	if campus == "" {
		campus = "旗山校区"
	}
	_, err := s.db.Exec(
		"UPDATE canteen SET name = ?, campus = ?, location = ?, type = COALESCE(?, type),\n"+
			"    avg_price = COALESCE(?, avg_price), tags = COALESCE(?, tags),\n"+
			"    lat = COALESCE(?, lat), lng = COALESCE(?, lng), cover_object_key = COALESCE(?, cover_object_key) WHERE id = ?",
		asString(input["name"]), campus, asString(input["location"]), typ, numOrNull(input["avgPrice"]),
		tagsJSON, lat, lng, cover, id)
	return err
}

// DeleteCanteen 下架食堂
func (s *AdminService) DeleteCanteen(id int64) error {
	_, err := s.db.Exec("UPDATE canteen SET enabled = 0 WHERE id = ?", id)
	return err
}

// SetCanteenStatus 点位上架/下架（enabled 0/1）
func (s *AdminService) SetCanteenStatus(id int64, enabled interface{}) error {
	n, ok := toNumber(enabled)
	if !ok || (int(n) != 0 && int(n) != 1) {
		return response.Invalid("状态不合法")
	}
	_, err := s.db.Exec("UPDATE canteen SET enabled = ? WHERE id = ?", int(n), id)
	return err
}

// SetCanteenPosition 点位地图坐标校准
func (s *AdminService) SetCanteenPosition(id int64, input map[string]interface{}) error {
	lat, ok1 := toNumber(input["lat"])
	lng, ok2 := toNumber(input["lng"])
	if !ok1 || !ok2 || math.Abs(lat) > 90 || math.Abs(lng) > 180 {
		return response.Invalid("坐标不合法")
	}
	_, err := s.db.Exec("UPDATE canteen SET lat = ?, lng = ? WHERE id = ?", lat, lng, id)
	return err
}

// CreateStation 新增档口
func (s *AdminService) CreateStation(input map[string]interface{}) (map[string]interface{}, error) {
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	res, err := s.db.Exec(
		"INSERT INTO station (canteen_id, name, category, cover_object_key) VALUES (?, ?, ?, ?)",
		asInt64(input["canteenId"]), asString(input["name"]), asString(input["category"]), cover)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateStation 编辑档口
func (s *AdminService) UpdateStation(id int64, input map[string]interface{}) error {
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	_, err := s.db.Exec(
		"UPDATE station SET name = ?, category = ?, cover_object_key = COALESCE(?, cover_object_key) WHERE id = ?",
		asString(input["name"]), asString(input["category"]), cover, id)
	return err
}

// DeleteStation 下架窗口（status=2）
func (s *AdminService) DeleteStation(id int64) error {
	_, err := s.db.Exec("UPDATE station SET status = 2 WHERE id = ?", id)
	return err
}

// SetStationStatus 窗口状态切换（0 营业 / 1 休摊 / 2 下架）
func (s *AdminService) SetStationStatus(id int64, status interface{}) error {
	n, ok := toNumber(status)
	if !ok || int(n) < 0 || int(n) > 2 {
		return response.Invalid("状态不合法")
	}
	_, err := s.db.Exec("UPDATE station SET status = ? WHERE id = ?", int(n), id)
	return err
}

// SetStationManager 指定窗口负责人
func (s *AdminService) SetStationManager(id, userID int64) error {
	u, err := s.db.QueryOne("SELECT id FROM `user` WHERE id = ?", userID)
	if err != nil {
		return err
	}
	if u == nil {
		return response.NotFound("用户不存在")
	}
	_, err = s.db.Exec("UPDATE station SET manager_user_id = ? WHERE id = ?", userID, id)
	return err
}

// recommendedBit 推荐菜布尔 → tinyint（未传/空串 → 0；布尔 true / 非零数字 → 1）
func recommendedBit(v interface{}) int {
	if v == nil {
		return 0
	}
	if s, ok := v.(string); ok {
		if strings.TrimSpace(s) == "" {
			return 0
		}
		// 与 Node 的布尔真值口径一致：非空字符串一律视为 true
		return 1
	}
	if b, ok := v.(bool); ok {
		return b2i(b)
	}
	if n, ok := toNumber(v); ok && n != 0 {
		return 1
	}
	return 0
}

func joinCSVInput(v interface{}) string {
	if arr, ok := v.([]interface{}); ok {
		parts := make([]string, 0, len(arr))
		for _, it := range arr {
			parts = append(parts, asString(it))
		}
		return strings.Join(parts, ",")
	}
	if arr, ok := v.([]string); ok {
		return strings.Join(arr, ",")
	}
	return asString(v)
}

// CreateDish 新增菜品
func (s *AdminService) CreateDish(input map[string]interface{}) (map[string]interface{}, error) {
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	price := float64(0)
	if n, ok := toNumber(input["price"]); ok {
		price = n
	}
	res, err := s.db.Exec(
		"INSERT INTO dish (station_id, name, price, taste_tags, taboo_tags, cover_object_key, is_recommended, first_seen_at)\n"+
			" VALUES (?, ?, ?, ?, ?, ?, ?, NOW())",
		asInt64(input["stationId"]), asString(input["name"]), price,
		joinCSVInput(input["tasteTags"]), joinCSVInput(input["tabooTags"]), cover, recommendedBit(input["recommended"]))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateDish 编辑菜品（不动 status；recommended 传了才更新）
func (s *AdminService) UpdateDish(id int64, input map[string]interface{}) error {
	var recommended interface{}
	if v := input["recommended"]; present(v) {
		recommended = recommendedBit(v)
	}
	price := float64(0)
	if n, ok := toNumber(input["price"]); ok {
		price = n
	}
	var cover interface{}
	if c := asString(input["coverObjectKey"]); c != "" {
		cover = c
	}
	_, err := s.db.Exec(
		"UPDATE dish SET name = ?, price = ?, taste_tags = ?, taboo_tags = ?, is_recommended = COALESCE(?, is_recommended),\n"+
			"    cover_object_key = COALESCE(?, cover_object_key) WHERE id = ?",
		asString(input["name"]), price, joinCSVInput(input["tasteTags"]), joinCSVInput(input["tabooTags"]),
		recommended, cover, id)
	return err
}

// DeleteDish 下架菜品
func (s *AdminService) DeleteDish(id int64) error {
	_, err := s.db.Exec("UPDATE dish SET status = 1 WHERE id = ?", id)
	return err
}

// SetDishStatus 菜品上架/下架（0 在售 / 1 下架）
func (s *AdminService) SetDishStatus(id int64, status interface{}) error {
	n, ok := toNumber(status)
	if !ok || (int(n) != 0 && int(n) != 1) {
		return response.Invalid("状态不合法")
	}
	_, err := s.db.Exec("UPDATE dish SET status = ? WHERE id = ?", int(n), id)
	return err
}

/* ---------------- 举报处理 ---------------- */

// ReportList 举报列表
func (s *AdminService) ReportList(status string, page, size int) (interface{}, error) {
	if status == "" {
		status = "open"
	}
	q, offset := pageArgs(page, size)
	if page == 0 {
		q.Size = 100
	}
	list, err := s.db.Query(
		"SELECT rp.*, u.nickname AS reporter_name,\n"+
			"        r.content AS review_content, r.status AS review_status\n"+
			" FROM report rp\n"+
			" JOIN `user` u ON u.id = rp.reporter_id\n"+
			" LEFT JOIN review r ON r.subject_type = 0 AND rp.subject_type = 0 AND r.id = rp.subject_id\n"+
			" WHERE rp.status = ? ORDER BY rp.created_at DESC, rp.id DESC LIMIT ? OFFSET ?", status, q.Size, offset)
	if err != nil || page == 0 {
		return list, err
	}
	total, err := s.db.QueryOne("SELECT COUNT(*) c FROM report WHERE status = ?", status)
	if err != nil {
		return nil, err
	}
	return model.NewPageResult(list, store.ToInt(total["c"]), q), nil
}

// HandleReport 处理举报（resolved 可连带折叠评价 / rejected）
func (s *AdminService) HandleReport(adminID, reportID int64, input map[string]interface{}) error {
	action := asString(input["action"])
	if action != "resolved" && action != "rejected" {
		return response.Invalid("action 不合法")
	}
	reason := asString(input["reason"])
	foldReview, _ := input["foldReview"].(bool)
	rp, err := s.db.QueryOne("SELECT * FROM report WHERE id = ?", reportID)
	if err != nil {
		return err
	}
	if rp == nil {
		return response.NotFound("举报不存在")
	}
	if asString(rp["status"]) != "open" {
		return response.Conflict("该举报已处理", nil)
	}
	if _, err := s.db.Exec(
		"UPDATE report SET status = ?, handled_by = ?, handled_at = NOW() WHERE id = ?",
		action, adminID, reportID); err != nil {
		return err
	}
	if action == "resolved" && store.ToInt(rp["subject_type"]) == 0 && foldReview {
		review, err := s.db.QueryOne("SELECT * FROM review WHERE id = ?", rp["subject_id"])
		if err != nil {
			return err
		}
		if review != nil && store.ToInt(review["status"]) == 0 {
			if _, err := s.db.Exec(
				"UPDATE review SET status = 2, status_reason = ? WHERE id = ?",
				"举报成立："+reason, rp["subject_id"]); err != nil {
				return err
			}
			if err := Recalc(s.db, store.ToInt(review["subject_type"]), store.ToInt(review["subject_id"])); err != nil {
				return err
			}
			if err := CreateNotification(s.db, asInt64(review["user_id"]), "report", "你的点评被举报成立",
				"你的点评已被下架。理由："+reason, "review", review["id"]); err != nil {
				return err
			}
		}
	}
	result := "被驳回"
	if action == "resolved" {
		result = "处理完成"
	}
	return CreateNotification(s.db, asInt64(rp["reporter_id"]), "report", "举报处理结果",
		"你提交的举报已"+result+"。"+reason, "report", rp["id"])
}

/* ---------------- 点位提交审核 ---------------- */

// PointSubmitList 点位提交列表（audit_status 0/1/2）
func (s *AdminService) PointSubmitList(status, page, size int) (interface{}, error) {
	q, offset := pageArgs(page, size)
	if page == 0 {
		q.Size = 100
	}
	total, err := s.db.QueryOne("SELECT COUNT(*) c FROM point_submit WHERE audit_status = ?", status)
	if err != nil {
		return nil, err
	}
	list, err := s.db.Query(
		"SELECT ps.*, u.nickname AS submitter_name,\n"+
			"        CASE ps.submit_type WHEN 1 THEN (SELECT name FROM canteen WHERE id = ps.target_id)\n"+
			"                            WHEN 2 THEN (SELECT name FROM station WHERE id = ps.target_id)\n"+
			"                            ELSE NULL END AS target_name\n"+
			" FROM point_submit ps JOIN `user` u ON u.id = ps.submitter_id\n"+
			" WHERE ps.audit_status = ? ORDER BY ps.created_at ASC, ps.id ASC LIMIT ? OFFSET ?", status, q.Size, offset)
	if err != nil {
		return nil, err
	}
	decoded := DecodeJSONRows(list, "payload")
	count := store.ToInt(total["c"])
	if page == 0 {
		return map[string]interface{}{"list": decoded, "total": count}, nil
	}
	return model.NewPageResult(decoded, count, q), nil
}

func parsePayload(v interface{}) map[string]interface{} {
	switch x := v.(type) {
	case string:
		var out map[string]interface{}
		if json.Unmarshal([]byte(x), &out) == nil && out != nil {
			return out
		}
	case []byte:
		var out map[string]interface{}
		if json.Unmarshal(x, &out) == nil && out != nil {
			return out
		}
	case map[string]interface{}:
		return x
	}
	return map[string]interface{}{}
}

// PointSubmitApprove 通过点位提交（按 submit_type 写入主表并通知）
func (s *AdminService) PointSubmitApprove(ctx context.Context, adminID, id int64, input map[string]interface{}) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT * FROM point_submit WHERE id = ?", id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("提交不存在")
	}
	if store.ToInt(row["audit_status"]) != 0 {
		return nil, response.Conflict("该提交已处理", nil)
	}
	userID := asInt64(row["submitter_id"])
	notify := PrivacyAllowed(s.db, userID, "audit")
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	comment := truncateRunes(asString(input["comment"]), 255)
	if err := claimPointSubmit(ctx, tx, id, adminID, 1, comment); err != nil {
		return nil, err
	}
	payload := parsePayload(row["payload"])
	name := strings.TrimSpace(asString(payload["name"]))
	var createdID interface{}
	submitType := store.ToInt(row["submit_type"])
	switch submitType {
	case 0:
		typ := 0
		if n, ok := toNumber(payload["type"]); ok {
			typ = int(n)
		}
		location := asString(payload["location"])
		var avgPrice interface{}
		if n, ok := toNumber(payload["avgPrice"]); ok {
			avgPrice = n
		}
		res, err := tx.ExecContext(ctx,
			"INSERT INTO canteen (name, type, campus, location, avg_price, created_by) VALUES (?, ?, ?, ?, ?, ?)",
			name, typ, "旗山校区", location, avgPrice, row["submitter_id"])
		if err != nil {
			return nil, err
		}
		cid, _ := res.LastInsertId()
		createdID = cid
	case 1:
		res, err := tx.ExecContext(ctx,
			"INSERT INTO station (canteen_id, name, category) VALUES (?, ?, ?)",
			row["target_id"], name, asString(payload["category"]))
		if err != nil {
			return nil, err
		}
		cid, _ := res.LastInsertId()
		createdID = cid
	case 2:
		price := float64(0)
		if n, ok := toNumber(payload["price"]); ok {
			price = n
		}
		res, err := tx.ExecContext(ctx,
			"INSERT INTO dish (station_id, name, price, taste_tags, taboo_tags, first_seen_at) VALUES (?, ?, ?, ?, ?, NOW())",
			row["target_id"], name, price, asString(payload["tasteTags"]), asString(payload["tabooTags"]))
		if err != nil {
			return nil, err
		}
		cid, _ := res.LastInsertId()
		createdID = cid
	}
	var passText string
	switch submitType {
	case 3:
		passText = "你提交的「" + name + "」入驻申请已通过，运营会尽快联系你开通档口后台"
	case 4:
		passText = "你提交的「" + name + "」纠错信息已通过，运营会尽快核对修正"
	default:
		passText = "你提交的「" + name + "」已审核通过并上架"
	}
	if notify {
		if err := insertNotification(tx.Exec, userID, "audit", "点位提交已通过", passText, "point_submit", id); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{"id": id, "createdId": createdID}, nil
}

// PointSubmitReject 驳回点位提交（必须给出意见）
func (s *AdminService) PointSubmitReject(ctx context.Context, adminID, id int64, input map[string]interface{}) error {
	comment := strings.TrimSpace(asString(input["comment"]))
	if n := len([]rune(comment)); n < 1 || n > 255 {
		return response.Invalid("请填写驳回意见（1-255 字）")
	}
	row, err := s.db.QueryOne("SELECT * FROM point_submit WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("提交不存在")
	}
	if store.ToInt(row["audit_status"]) != 0 {
		return response.Conflict("该提交已处理", nil)
	}
	userID := asInt64(row["submitter_id"])
	notify := PrivacyAllowed(s.db, userID, "audit")
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := claimPointSubmit(ctx, tx, id, adminID, 2, comment); err != nil {
		return err
	}
	payload := parsePayload(row["payload"])
	name := truncateRunes(asString(payload["name"]), 32)
	if name == "" {
		name = "内容"
	}
	if notify {
		if err := insertNotification(tx.Exec, userID, "audit", "点位提交未通过", "你提交的「"+name+"」未通过审核。理由："+comment, "point_submit", id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func claimPointSubmit(ctx context.Context, tx *sql.Tx, id, adminID int64, status int, comment string) error {
	result, err := tx.ExecContext(ctx,
		"UPDATE point_submit SET audit_status = ?, auditor_id = ?, audit_comment = ? WHERE id = ? AND audit_status = 0",
		status, adminID, comment, id)
	if err != nil {
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if changed == 0 {
		return response.Conflict("该提交已处理", nil)
	}
	return nil
}

/* ---------------- 用户治理 ---------------- */

// UserList 用户搜索
func (s *AdminService) UserList(q string) ([]store.Row, error) {
	kw := "%" + q + "%"
	return s.db.Query(
		"SELECT id, username, nickname, avatar, role, status, muted_until, created_at,\n"+
			"    (SELECT COUNT(*) FROM review WHERE user_id = user.id) AS review_count,\n"+
			"    (SELECT COUNT(*) FROM post WHERE user_id = user.id AND deleted_at IS NULL) AS post_count,\n"+
			"    (SELECT COUNT(*) FROM check_in WHERE user_id = user.id) AS checkin_count\n"+
			" FROM user WHERE username LIKE ? OR nickname LIKE ? ORDER BY id LIMIT 50", kw, kw)
}

// SetUserStatus 禁言/封禁/恢复
func (s *AdminService) SetUserStatus(userID int64, input map[string]interface{}) error {
	n, ok := toNumber(input["status"])
	if !ok || int(n) < 0 || int(n) > 2 {
		return response.Invalid("状态不合法")
	}
	status := int(n)
	days := 0
	if d, ok := toNumber(input["days"]); ok {
		days = int(d)
	}
	reason := asString(input["reason"])
	u, err := s.db.QueryOne("SELECT * FROM `user` WHERE id = ?", userID)
	if err != nil {
		return err
	}
	if u == nil {
		return response.NotFound("用户不存在")
	}
	if store.ToInt(u["role"]) == 1 {
		return response.Forbidden("不能处置管理员账号")
	}
	var mutedUntil interface{}
	if status == 1 {
		mutedUntil = timeNowPlusDays(days)
	}
	if _, err := s.db.Exec("UPDATE `user` SET status = ?, muted_until = ? WHERE id = ?", status, mutedUntil, userID); err != nil {
		return err
	}
	var text string
	switch status {
	case 0:
		text = "账号已恢复正常"
	case 1:
		text = "你已被禁言 " + itoaInt(days) + " 天"
	case 2:
		text = "你的账号已被封禁（只读模式）"
	}
	notifyType := "mute"
	if status == 2 {
		notifyType = "ban"
	}
	return CreateNotification(s.db, userID, notifyType, "账号状态变更", text+"。理由："+reason, nil, nil)
}

// UserContent 单个用户内容概览（点评/动态/打卡各最近 20 条）
func (s *AdminService) UserContent(userID int64) (map[string]interface{}, error) {
	u, err := s.db.QueryOne("SELECT id, username, nickname, avatar, role, status, created_at FROM `user` WHERE id = ?", userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, response.NotFound("用户不存在")
	}
	reviews, err := s.db.Query(
		"SELECT r.id, r.subject_type, r.subject_id, r.overall_score, LEFT(r.content, 60) AS content,\n"+
			"        r.status, r.created_at,\n"+
			"        CASE r.subject_type\n"+
			"            WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)\n"+
			"            WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)\n"+
			"            WHEN 2 THEN (SELECT name FROM canteen WHERE id = r.subject_id)\n"+
			"            ELSE NULL END AS subject_name\n"+
			" FROM review r WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 20", userID)
	if err != nil {
		return nil, err
	}
	posts, err := s.db.Query(
		"SELECT id, LEFT(content, 60) AS content, status, visibility, like_count, comment_count, created_at\n"+
			" FROM post WHERE user_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 20", userID)
	if err != nil {
		return nil, err
	}
	checkins, err := s.db.Query(
		"SELECT c.id, c.canteen_id, cn.name AS canteen_name, c.check_in_date, c.visibility,\n"+
			"        LEFT(c.note, 60) AS note, c.created_at\n"+
			" FROM check_in c LEFT JOIN canteen cn ON cn.id = c.canteen_id\n"+
			" WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 20", userID)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"user": u, "reviews": reviews, "posts": posts, "checkins": checkins}, nil
}

/* ---------------- 社区内容管理 ---------------- */

// pageArgs 分页参数归一：page≥1，size 1~50
func pageArgs(page, size int) (model.PageQuery, int) {
	q := model.NewPageQuery(page, size, 20, 50)
	return q, q.Offset()
}

// CommunityPostList 社区动态列表
func (s *AdminService) CommunityPostList(q string, page, size int) (model.PageResult, error) {
	pq, off := pageArgs(page, size)
	kw := "%" + q + "%"
	where := "WHERE p.deleted_at IS NULL AND (p.content LIKE ? OR u.nickname LIKE ? OR u.username LIKE ?)"
	total, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM post p JOIN `user` u ON u.id = p.user_id "+where, kw, kw, kw)
	if err != nil {
		return model.PageResult{}, err
	}
	list, err := s.db.Query(
		"SELECT p.id, p.user_id, p.content, p.images, p.media, p.status, p.visibility,\n"+
			"        p.like_count, p.comment_count, p.created_at,\n"+
			"        u.username, u.nickname\n"+
			" FROM post p JOIN `user` u ON u.id = p.user_id "+where+
			" ORDER BY p.id DESC LIMIT ? OFFSET ?", kw, kw, kw, pq.Size, off)
	if err != nil {
		return model.PageResult{}, err
	}
	return model.NewPageResult(DecodeJSONRows(list, "images", "media"), store.ToInt(total["c"]), pq), nil
}

// CommunityPostDelete 删除社区动态（软删 + 评论折叠）
func (s *AdminService) CommunityPostDelete(id int64) error {
	res, err := s.db.Exec("UPDATE post SET deleted_at = NOW(), status = 2 WHERE id = ? AND deleted_at IS NULL", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return response.NotFound("动态不存在或已删除")
	}
	_, err = s.db.Exec(
		"UPDATE post_comment SET status = 1, deleted_at = NOW() WHERE parent_type = 0 AND parent_id = ? AND deleted_at IS NULL", id)
	return err
}

// ReviewAdminList 点评列表（可按状态过滤）
func (s *AdminService) ReviewAdminList(q string, status string, page, size int) (model.PageResult, error) {
	pq, off := pageArgs(page, size)
	kw := "%" + q + "%"
	where := []string{"(r.content LIKE ? OR u.nickname LIKE ? OR u.username LIKE ?)"}
	params := []interface{}{kw, kw, kw}
	if strings.TrimSpace(status) != "" {
		if n, ok := toNumber(status); ok {
			where = append(where, "r.status = ?")
			params = append(params, int(n))
		}
	}
	whereSQL := "WHERE " + strings.Join(where, " AND ")
	total, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM review r JOIN `user` u ON u.id = r.user_id "+whereSQL, params...)
	if err != nil {
		return model.PageResult{}, err
	}
	listParams := append(append([]interface{}{}, params...), pq.Size, off)
	list, err := s.db.Query(
		"SELECT r.id, r.user_id, r.subject_type, r.subject_id, r.overall_score, r.content,\n"+
			"        r.status, r.created_at, u.username, u.nickname,\n"+
			"        CASE r.subject_type\n"+
			"            WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)\n"+
			"            WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)\n"+
			"            WHEN 2 THEN (SELECT name FROM canteen WHERE id = r.subject_id)\n"+
			"            ELSE NULL END AS subject_name\n"+
			" FROM review r JOIN `user` u ON u.id = r.user_id "+whereSQL+
			" ORDER BY r.id DESC LIMIT ? OFFSET ?", listParams...)
	if err != nil {
		return model.PageResult{}, err
	}
	return model.NewPageResult(list, store.ToInt(total["c"]), pq), nil
}

// ReviewAdminDelete 删除点评（图片/回复/点赞一并清理 + 重算聚合）
func (s *AdminService) ReviewAdminDelete(id int64) error {
	row, err := s.db.QueryOne("SELECT subject_type, subject_id FROM review WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("评价不存在")
	}
	for _, sql := range []string{
		"DELETE FROM review_image WHERE review_id = ?",
		"DELETE FROM review_reply WHERE review_id = ?",
		"DELETE FROM review_like WHERE review_id = ?",
		"DELETE FROM review WHERE id = ?",
	} {
		if _, err := s.db.Exec(sql, id); err != nil {
			return err
		}
	}
	return Recalc(s.db, store.ToInt(row["subject_type"]), store.ToInt(row["subject_id"]))
}

// CheckinAdminList 打卡列表
func (s *AdminService) CheckinAdminList(q string, page, size int) (model.PageResult, error) {
	pq, off := pageArgs(page, size)
	kw := "%" + q + "%"
	where := "WHERE (u.nickname LIKE ? OR u.username LIKE ? OR c.note LIKE ? OR cn.name LIKE ?)"
	total, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM check_in c\n"+
			" LEFT JOIN `user` u ON u.id = c.user_id\n"+
			" LEFT JOIN canteen cn ON cn.id = c.canteen_id "+where, kw, kw, kw, kw)
	if err != nil {
		return model.PageResult{}, err
	}
	list, err := s.db.Query(
		"SELECT c.id, c.user_id, c.canteen_id, c.check_in_date, c.visibility, c.note,\n"+
			"        c.photos, c.dish_ids, c.created_at, u.username, u.nickname, cn.name AS canteen_name\n"+
			" FROM check_in c\n"+
			" LEFT JOIN `user` u ON u.id = c.user_id\n"+
			" LEFT JOIN canteen cn ON cn.id = c.canteen_id "+where+
			" ORDER BY c.id DESC LIMIT ? OFFSET ?", kw, kw, kw, kw, pq.Size, off)
	if err != nil {
		return model.PageResult{}, err
	}
	return model.NewPageResult(DecodeJSONRows(list, "photos", "dish_ids"), store.ToInt(total["c"]), pq), nil
}

// CheckinAdminDelete 删除打卡记录
func (s *AdminService) CheckinAdminDelete(id int64) error {
	res, err := s.db.Exec("DELETE FROM check_in WHERE id = ?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return response.NotFound("打卡记录不存在")
	}
	return nil
}

/* ---------------- 敏感词库 ---------------- */

// WordList 敏感词列表
func (s *AdminService) WordList() ([]store.Row, error) {
	return s.db.Query("SELECT id, word, level FROM banned_word ORDER BY level, id")
}

// WordAdd 新增/更新敏感词并重建 DFA
func (s *AdminService) WordAdd(input map[string]interface{}) error {
	word := strings.TrimSpace(asString(input["word"]))
	if word == "" {
		return response.Invalid("词语不能为空")
	}
	n, ok := toNumber(input["level"])
	if !ok || (int(n) != 1 && int(n) != 2 && int(n) != 3) {
		return response.Invalid("level 需为 1/2/3")
	}
	if _, err := s.db.Exec(
		"INSERT INTO banned_word (word, level) VALUES (?, ?) ON DUPLICATE KEY UPDATE level = VALUES(level)",
		word, int(n)); err != nil {
		return err
	}
	return s.dfa.LoadFromDB(s.db)
}

// WordDelete 删除敏感词并重建 DFA
func (s *AdminService) WordDelete(id int64) error {
	if _, err := s.db.Exec("DELETE FROM banned_word WHERE id = ?", id); err != nil {
		return err
	}
	return s.dfa.LoadFromDB(s.db)
}

/* ---------------- 数据看板 ---------------- */

// Dashboard 看板数据
func (s *AdminService) Dashboard() (map[string]interface{}, error) {
	reviewsDaily, err := s.db.Query(
		"SELECT DATE(created_at) d, COUNT(*) c FROM review\n" +
			" WHERE created_at > NOW() - INTERVAL 30 DAY GROUP BY DATE(created_at) ORDER BY d")
	if err != nil {
		return nil, err
	}
	reportsDaily, err := s.db.Query(
		"SELECT DATE(created_at) d, COUNT(*) c FROM report\n" +
			" WHERE created_at > NOW() - INTERVAL 30 DAY GROUP BY DATE(created_at) ORDER BY d")
	if err != nil {
		return nil, err
	}
	ratingDist, err := s.db.Query(
		"SELECT ROUND(overall_score) AS score, COUNT(*) c FROM review WHERE status = 0\n" +
			" GROUP BY ROUND(overall_score) ORDER BY score")
	if err != nil {
		return nil, err
	}
	auditDaily, err := s.db.Query(
		"SELECT DATE(updated_at) d,\n" +
			"        SUM(status = 2) offline, SUM(status = 3) rejected,\n" +
			"        SUM(status = 0 AND status_reason <> '') passed\n" +
			" FROM review WHERE updated_at > NOW() - INTERVAL 30 DAY\n" +
			" GROUP BY DATE(updated_at) ORDER BY d")
	if err != nil {
		return nil, err
	}
	totals, err := s.db.QueryOne(
		"SELECT (SELECT COUNT(*) FROM review) totalReviews,\n" +
			"        (SELECT COUNT(*) FROM review WHERE status = 1) pendingReviews,\n" +
			"        (SELECT COUNT(*) FROM report WHERE status = 'open') openReports,\n" +
			"        (SELECT COUNT(*) FROM user) totalUsers,\n" +
			"        (SELECT COUNT(*) FROM point_submit WHERE audit_status = 0) pendingSubmits,\n" +
			"        (SELECT COUNT(*) FROM canteen) totalPoints")
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"reviewsDaily": reviewsDaily, "reportsDaily": reportsDaily, "ratingDist": ratingDist,
		"auditDaily": auditDaily, "totals": totals,
	}, nil
}

/* ---------------- 窗口公告管理 ---------------- */

// PostList 公告列表（最近 200 条）
func (s *AdminService) PostList() ([]store.Row, error) {
	return s.db.Query(
		"SELECT p.*, s.name AS station_name, c.name AS canteen_name, u.nickname AS author_name\n" +
			" FROM station_post p\n" +
			" JOIN station s ON s.id = p.station_id\n" +
			" JOIN canteen c ON c.id = s.canteen_id\n" +
			" JOIN `user` u ON u.id = p.author_id\n" +
			" ORDER BY p.id DESC LIMIT 200")
}

// PostCreate 后台直接发布公告
func (s *AdminService) PostCreate(adminID int64, input map[string]interface{}) (map[string]interface{}, error) {
	stationID := asInt64(input["stationId"])
	st, err := s.db.QueryOne("SELECT id FROM station WHERE id = ? AND status = 0", stationID)
	if err != nil {
		return nil, err
	}
	if st == nil {
		return nil, response.NotFound("窗口不存在或已下架")
	}
	typ := asString(input["type"])
	ok := false
	for _, t := range stationPostTypes {
		if t == typ {
			ok = true
			break
		}
	}
	if !ok {
		return nil, response.Invalid("公告类型不合法")
	}
	content := strings.TrimSpace(asString(input["content"]))
	if content == "" {
		return nil, response.Invalid("公告内容必填")
	}
	days := 3
	if n, ok := toNumber(input["days"]); ok && int(n) != 0 {
		days = int(n)
	}
	res, err := s.db.Exec(
		"INSERT INTO station_post (station_id, author_id, type, content, starts_at, ends_at) VALUES (?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? DAY))",
		stationID, adminID, typ, truncateRunes(content, 200), days)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// PostDelete 删除公告（硬删）
func (s *AdminService) PostDelete(id int64) error {
	res, err := s.db.Exec("DELETE FROM station_post WHERE id = ?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return response.NotFound("公告不存在")
	}
	return nil
}

/* ---------------- 运维维护 ---------------- */

// MaintenanceRecalc 全量重算聚合摘要
func (s *AdminService) MaintenanceRecalc() (map[string]interface{}, error) {
	if _, err := RecalcAll(s.db); err != nil {
		return nil, err
	}
	return map[string]interface{}{"recalculated": true}, nil
}
