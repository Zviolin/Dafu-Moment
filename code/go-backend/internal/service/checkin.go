// Package service · 打卡（2.0 主库口径，对应 Node 版 checkin-legacy.service.js）。
// 一人一点位一天一条；删除为物理删；日期按 +08:00 生成 YYYY-MM-DD。
package service

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// CheckinService 打卡服务
type CheckinService struct {
	db  *store.DB
	cfg *config.Config
}

// NewCheckinService 构造
func NewCheckinService(db *store.DB, cfg *config.Config) *CheckinService {
	return &CheckinService{db: db, cfg: cfg}
}

// todayStr 今日日期串（+08:00）
func todayStr() string {
	return time.Now().UTC().Add(8 * time.Hour).Format("2006-01-02")
}

// prevDay 前一天
func prevDay(day string) string {
	t, err := time.Parse("2006-01-02", day)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, -1).Format("2006-01-02")
}

// parseArr 防御解析 JSON 数组列
func parseArr(v interface{}) []interface{} {
	switch x := v.(type) {
	case []interface{}:
		return x
	case string:
		var out []interface{}
		if err := json.Unmarshal([]byte(x), &out); err != nil {
			return []interface{}{}
		}
		return out
	case []byte:
		var out []interface{}
		if err := json.Unmarshal(x, &out); err != nil {
			return []interface{}{}
		}
		return out
	}
	return []interface{}{}
}

// CheckinInput 提交打卡入参
type CheckinInput struct {
	CanteenID  *int64
	StationID  *int64
	DishID     *int64
	Visibility int
	Note       string
	Photos     []string
	DishIDs    []int64
	Again      bool
}

// resolveCanteenID 解析打卡目标点位（食堂/档口/菜品三种入口）
func (s *CheckinService) resolveCanteenID(in CheckinInput) (int64, error) {
	if in.CanteenID != nil {
		row, err := s.db.QueryOne("SELECT id FROM canteen WHERE id = ?", *in.CanteenID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("点位不存在")
		}
		return *in.CanteenID, nil
	}
	if in.StationID != nil {
		row, err := s.db.QueryOne("SELECT canteen_id FROM station WHERE id = ? AND status < 2", *in.StationID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("档口不存在或已下架")
		}
		return asInt64(row["canteen_id"]), nil
	}
	if in.DishID != nil {
		row, err := s.db.QueryOne(
			`SELECT s.canteen_id FROM dish d JOIN station s ON s.id = d.station_id
             WHERE d.id = ? AND d.status = 0 AND s.status < 2`, *in.DishID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("菜品不存在或已下架")
		}
		return asInt64(row["canteen_id"]), nil
	}
	return 0, response.Invalid("请指定要打卡的食堂、档口或菜品")
}

// Create 提交打卡（撞唯一键 → 409 + data.checkinId）
func (s *CheckinService) Create(uid int64, in CheckinInput) (map[string]interface{}, error) {
	canteenID, err := s.resolveCanteenID(in)
	if err != nil {
		return nil, err
	}
	today := todayStr()
	photosJSON, _ := json.Marshal(in.Photos)
	dishJSON, _ := json.Marshal(in.DishIDs)
	_, err = s.db.Exec(
		"INSERT INTO check_in (user_id, canteen_id, check_in_date, visibility, note, photos, dish_ids) VALUES (?, ?, ?, ?, ?, ?, ?)",
		uid, canteenID, today, in.Visibility, in.Note, string(photosJSON), string(dishJSON))
	if err != nil {
		if isDuplicateKey(err) {
			existing, _ := s.db.QueryOne(
				"SELECT id FROM check_in WHERE user_id = ? AND canteen_id = ? AND check_in_date = ?",
				uid, canteenID, today)
			var data interface{}
			if existing != nil {
				data = map[string]interface{}{"checkinId": existing["id"]}
			}
			return nil, response.Conflict("今天已在该点位打过卡", data)
		}
		return nil, err
	}
	res, _ := s.db.QueryOne(
		"SELECT id FROM check_in WHERE user_id = ? AND canteen_id = ? AND check_in_date = ?",
		uid, canteenID, today)
	return map[string]interface{}{
		"checkinId": res["id"], "checkinDate": today, "canteenId": canteenID,
	}, nil
}

// Append 「另记一条」：并入当天既有记录（事务 + FOR UPDATE）
func (s *CheckinService) Append(ctx context.Context, uid int64, canteenID int64, dishIDs []int64, photos []string, note string) (map[string]interface{}, error) {
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	row, qerr := tx.QueryContext(ctx,
		"SELECT id, dish_ids, photos, note FROM check_in WHERE user_id = ? AND canteen_id = ? AND check_in_date = ? FOR UPDATE",
		uid, canteenID, todayStr())
	if qerr != nil {
		_ = tx.Rollback()
		return nil, qerr
	}
	var id int64
	var oldDish, oldPhotos []byte
	var oldNote *string
	has := false
	if row.Next() {
		has = true
		if err := row.Scan(&id, &oldDish, &oldPhotos, &oldNote); err != nil {
			row.Close()
			_ = tx.Rollback()
			return nil, err
		}
	}
	row.Close()
	if !has {
		_ = tx.Rollback()
		return nil, response.NotFound("今天还没有在该点位打卡，请先打卡")
	}

	mergedDish := mergeInt64(parseArr(oldDish), dishIDs)
	mergedPhotos := append(splitArrStrings(parseArr(oldPhotos)), photos...)
	if len(mergedPhotos) > s.cfg.Numbers.CheckinPhotosMax {
		_ = tx.Rollback()
		return nil, response.Invalid(fmt.Sprintf("图片最多 %d 张", s.cfg.Numbers.CheckinPhotosMax))
	}
	finalNote := note
	if finalNote == "" && oldNote != nil {
		finalNote = *oldNote
	}
	dishJSON, _ := json.Marshal(mergedDish)
	photosJSON, _ := json.Marshal(mergedPhotos)
	if _, err := tx.ExecContext(ctx, "UPDATE check_in SET dish_ids = ?, photos = ?, note = ? WHERE id = ?",
		string(dishJSON), string(photosJSON), finalNote, id); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{"checkinId": id, "dishIds": mergedDish}, nil
}

// List 我的打卡记录（分页四键）
func (s *CheckinService) List(uid int64, canteenID *int64, page, size int) (map[string]interface{}, error) {
	where := []string{"ci.user_id = ?"}
	params := []interface{}{uid}
	if canteenID != nil {
		where = append(where, "ci.canteen_id = ?")
		params = append(params, *canteenID)
	}
	w := strings.Join(where, " AND ")
	total, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM check_in ci WHERE "+w, params...)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT ci.id, ci.canteen_id, c.name AS canteen_name,
                DATE_FORMAT(ci.check_in_date, '%Y-%m-%d') AS check_in_date,
                ci.visibility, ci.note, ci.photos, ci.dish_ids, ci.created_at
         FROM check_in ci JOIN canteen c ON c.id = ci.canteen_id
         WHERE `+w+`
         ORDER BY ci.check_in_date DESC, ci.id DESC
         LIMIT ? OFFSET ?`,
		append(params, size, (page-1)*size)...)
	if err != nil {
		return nil, err
	}

	names, err := s.dishNames(rowDishIDs(rows))
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		item := toCheckinResp(r)
		dishes := make([]map[string]interface{}, 0)
		for _, id := range int64List(parseArr(r["dish_ids"])) {
			if id <= 0 {
				continue
			}
			name, ok := names[id]
			if !ok || name == "" {
				continue
			}
			dishes = append(dishes, map[string]interface{}{"id": id, "name": name})
		}
		item["dishes"] = dishes
		list = append(list, item)
	}
	return map[string]interface{}{"list": list, "total": store.ToInt(total["n"]), "page": page, "size": size}, nil
}

// ListUser 某用户的打卡列表（个人主页；他人只看公开）
func (s *CheckinService) ListUser(userID int64, viewerID *int64, page, size int) (map[string]interface{}, error) {
	isSelf := viewerID != nil && *viewerID == userID
	where := []string{"ci.user_id = ?"}
	if !isSelf {
		where = append(where, "ci.visibility = 1")
	}
	w := strings.Join(where, " AND ")
	total, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM check_in ci WHERE "+w, userID)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT ci.id, ci.canteen_id, c.name AS canteen_name, c.cover_object_key AS canteen_cover,
                DATE_FORMAT(ci.check_in_date, '%Y-%m-%d') AS check_in_date,
                ci.visibility, ci.note, ci.photos, ci.dish_ids, ci.created_at
         FROM check_in ci JOIN canteen c ON c.id = ci.canteen_id
         WHERE `+w+`
         ORDER BY ci.check_in_date DESC, ci.id DESC
         LIMIT ? OFFSET ?`, userID, size, (page-1)*size)
	if err != nil {
		return nil, err
	}
	infos, err := s.dishInfos(rowDishIDs(rows))
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		dishes := make([]map[string]interface{}, 0)
		for _, id := range int64List(parseArr(r["dish_ids"])) {
			if id <= 0 {
				continue
			}
			info, ok := infos[id]
			if !ok || info["name"] == "" {
				continue
			}
			dishes = append(dishes, map[string]interface{}{"id": id, "name": info["name"], "cover": info["cover"]})
		}
		list = append(list, map[string]interface{}{
			"id":           r["id"],
			"canteenId":    r["canteen_id"],
			"canteenName":  r["canteen_name"],
			"canteenCover": asString(r["canteen_cover"]),
			"checkinDate":  r["check_in_date"],
			"visibility":   r["visibility"],
			"note":         asString(r["note"]),
			"photos":       filterTruthy(parseArr(r["photos"])),
			"dishes":       dishes,
			"createdAt":    r["created_at"],
		})
	}
	return map[string]interface{}{"list": list, "total": store.ToInt(total["n"]), "page": page, "size": size}, nil
}

// Get 打卡详情
func (s *CheckinService) Get(id int64, viewerID *int64) (map[string]interface{}, error) {
	row, err := s.db.QueryOne(
		`SELECT ci.id, ci.user_id, ci.canteen_id, c.name AS canteen_name,
                DATE_FORMAT(ci.check_in_date, '%Y-%m-%d') AS check_in_date,
                ci.visibility, ci.note, ci.photos, ci.dish_ids, ci.created_at,
                u.nickname, u.avatar, u.avatar_object_key
         FROM check_in ci
         JOIN canteen c ON c.id = ci.canteen_id
         JOIN user u ON u.id = ci.user_id
         WHERE ci.id = ?`, id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("打卡记录不存在")
	}
	ownerID := asInt64(row["user_id"])
	isOwner := viewerID != nil && *viewerID == ownerID
	visibility := store.ToInt(row["visibility"])
	if visibility == 0 {
		visibility = 1
	}
	if visibility == 2 && !isOwner {
		return nil, response.Forbidden("该打卡仅作者本人可见")
	}

	dishIDs := int64List(parseArr(row["dish_ids"]))
	dishes := make([]map[string]interface{}, 0)
	if len(dishIDs) > 0 {
		holes := placeholders(len(dishIDs))
		args := make([]interface{}, len(dishIDs))
		for i, v := range dishIDs {
			args[i] = v
		}
		rows, err := s.db.Query("SELECT id, name, price, cover_object_key FROM dish WHERE id IN ("+holes+")", args...)
		if err != nil {
			return nil, err
		}
		byID := make(map[int64]store.Row, len(rows))
		for _, d := range rows {
			byID[asInt64(d["id"])] = d
		}
		for _, did := range dishIDs {
			d, ok := byID[did]
			if !ok {
				continue
			}
			dishes = append(dishes, map[string]interface{}{
				"id": d["id"], "name": d["name"], "price": asFloat(d["price"]),
				"cover_object_key": nullIfEmpty(d["cover_object_key"]),
			})
		}
	}

	anonymous := visibility == 3
	userID := ownerID
	nickname := asString(row["nickname"])
	avatar := row["avatar"]
	avatarKey := nullIfEmpty(row["avatar_object_key"])
	if anonymous && !isOwner {
		userID = 0
		nickname = "匿名同学"
		avatar = int64(-1)
		avatarKey = nil
	}
	return map[string]interface{}{
		"id": row["id"], "userId": userID, "nickname": nickname, "avatar": avatar,
		"avatar_object_key": avatarKey, "isOwner": isOwner, "isAnonymous": anonymous,
		"canteenId": row["canteen_id"], "canteenName": row["canteen_name"],
		"checkinDate": row["check_in_date"], "visibility": visibility,
		"note": asString(row["note"]), "photos": filterTruthy(parseArr(row["photos"])),
		"dishes": dishes, "createdAt": row["created_at"],
	}, nil
}

// Calendar 打卡日历（按月聚合）
func (s *CheckinService) Calendar(uid int64, month string) (map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT DATE_FORMAT(check_in_date, '%Y-%m-%d') AS check_in_date, visibility, dish_ids
         FROM check_in
         WHERE user_id = ? AND DATE_FORMAT(check_in_date, '%Y-%m') = ?
         ORDER BY check_in_date, id`, uid, month)
	if err != nil {
		return nil, err
	}
	order := make([]string, 0)
	byDay := map[string]map[string]interface{}{}
	dishSets := map[string][]int64{}
	for _, r := range rows {
		day := asString(r["check_in_date"])
		item, ok := byDay[day]
		if !ok {
			item = map[string]interface{}{
				"checkinDate": day, "count": int64(0),
				"visibility": r["visibility"], "dishIds": []int64{},
			}
			byDay[day] = item
			order = append(order, day)
		}
		item["count"] = item["count"].(int64) + 1
		if store.ToInt(r["visibility"]) < store.ToInt(item["visibility"]) {
			item["visibility"] = r["visibility"]
		}
		dishSets[day] = mergeInt64Values(dishSets[day], int64List(parseArr(r["dish_ids"])))
	}
	days := make([]map[string]interface{}, 0, len(order))
	for _, day := range order {
		item := byDay[day]
		item["dishIds"] = dishSets[day]
		days = append(days, item)
	}
	return map[string]interface{}{"days": days}, nil
}

// Stats 打卡统计（totalDays/monthDays/continuousDays/monthCanteens）
func (s *CheckinService) Stats(uid int64) (map[string]interface{}, error) {
	today := todayStr()
	month := today[:7]
	rows, err := s.db.Query(
		`SELECT DISTINCT DATE_FORMAT(check_in_date, '%Y-%m-%d') AS d
         FROM check_in WHERE user_id = ? ORDER BY d DESC`, uid)
	if err != nil {
		return nil, err
	}
	days := make([]string, 0, len(rows))
	for _, r := range rows {
		days = append(days, asString(r["d"]))
	}
	continuous := 0
	expect := today
	if len(days) > 0 && days[0] != today {
		yesterday := prevDay(today)
		if days[0] == yesterday {
			expect = yesterday
		} else {
			expect = ""
		}
	}
	for _, d := range days {
		if d != expect {
			break
		}
		continuous++
		expect = prevDay(expect)
	}
	canteenRow, err := s.db.QueryOne(
		`SELECT COUNT(DISTINCT canteen_id) AS n FROM check_in
         WHERE user_id = ? AND DATE_FORMAT(check_in_date, '%Y-%m') = ?`, uid, month)
	if err != nil {
		return nil, err
	}
	monthDays := 0
	for _, d := range days {
		if strings.HasPrefix(d, month) {
			monthDays++
		}
	}
	return map[string]interface{}{
		"totalDays": len(days), "monthDays": monthDays, "continuousDays": continuous,
		"monthCanteens": store.ToInt(canteenRow["n"]),
	}, nil
}

// Delete 删除打卡（物理删；非本人 403）
func (s *CheckinService) Delete(uid, id int64) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT id, user_id FROM check_in WHERE id = ?", id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("打卡记录不存在")
	}
	if asInt64(row["user_id"]) != uid {
		return nil, response.Forbidden("不能删除他人的打卡记录")
	}
	if _, err := s.db.Exec("DELETE FROM check_in WHERE id = ?", id); err != nil {
		return nil, err
	}
	return map[string]interface{}{"deleted": true, "checkinId": id}, nil
}

/* ---------------- 行映射与小工具 ---------------- */

func toCheckinResp(r store.Row) map[string]interface{} {
	out := map[string]interface{}{
		"id": r["id"], "canteenId": r["canteen_id"],
		"checkinDate": r["check_in_date"], "visibility": r["visibility"],
		"note": r["note"], "photos": parseArr(r["photos"]), "dishIds": int64List(parseArr(r["dish_ids"])),
		"createdAt": r["created_at"],
	}
	if name := asString(r["canteen_name"]); name != "" {
		out["canteenName"] = name
	}
	return out
}

func rowDishIDs(rows []store.Row) []int64 {
	seen := map[int64]bool{}
	out := make([]int64, 0)
	for _, r := range rows {
		for _, id := range int64List(parseArr(r["dish_ids"])) {
			if id > 0 && !seen[id] {
				seen[id] = true
				out = append(out, id)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

func (s *CheckinService) dishNames(ids []int64) (map[int64]string, error) {
	out := map[int64]string{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query("SELECT id, name FROM dish WHERE id IN ("+placeholders(len(ids))+")", int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	for _, d := range rows {
		out[asInt64(d["id"])] = asString(d["name"])
	}
	return out, nil
}

func (s *CheckinService) dishInfos(ids []int64) (map[int64]map[string]interface{}, error) {
	out := map[int64]map[string]interface{}{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(
		"SELECT id, name, cover_object_key FROM dish WHERE id IN ("+placeholders(len(ids))+")", int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	for _, d := range rows {
		out[asInt64(d["id"])] = map[string]interface{}{
			"name": asString(d["name"]), "cover": asString(d["cover_object_key"]),
		}
	}
	return out, nil
}

func int64List(arr []interface{}) []int64 {
	out := make([]int64, 0, len(arr))
	for _, v := range arr {
		switch x := v.(type) {
		case float64:
			out = append(out, int64(x))
		case int64:
			out = append(out, x)
		case string:
			var n int64
			_, _ = fmt.Sscanf(x, "%d", &n)
			out = append(out, n)
		}
	}
	return out
}

// mergeInt64 JS 的 [...new Set([...a, ...b])]
func mergeInt64(old []interface{}, add []int64) []int64 {
	return mergeInt64Values(int64List(old), add)
}

func mergeInt64Values(a, b []int64) []int64 {
	seen := map[int64]bool{}
	out := make([]int64, 0, len(a)+len(b))
	for _, v := range append(append([]int64{}, a...), b...) {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

func splitArrStrings(arr []interface{}) []string {
	out := make([]string, 0, len(arr))
	for _, v := range arr {
		if s, ok := v.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func filterTruthy(arr []interface{}) []interface{} {
	out := make([]interface{}, 0, len(arr))
	for _, v := range arr {
		if v != nil && v != "" {
			out = append(out, v)
		}
	}
	return out
}

func placeholders(n int) string {
	parts := make([]string, n)
	for i := range parts {
		parts[i] = "?"
	}
	return strings.Join(parts, ",")
}

func int64Args(ids []int64) []interface{} {
	args := make([]interface{}, len(ids))
	for i, v := range ids {
		args[i] = v
	}
	return args
}
