// Package service · 口味画像（对应 Node 版 taste.service.js）。
// 由已发布评价、收藏与打卡（可选表）聚合五维画像；样本不足只返回提示。
package service

import (
	"database/sql"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

var canteenTypeLabel = map[int]string{0: "校内食堂", 1: "永嘉天地", 2: "学生街", 3: "周边其他"}

type styleRule struct {
	style string
	re    *regexp.Regexp
}

var styleRules = []styleRule{
	{"无辣不欢", regexp.MustCompile(`辣`)},
	{"清淡本味", regexp.MustCompile(`清淡|少油|爽口|素食|轻食`)},
	{"清甜挂", regexp.MustCompile(`甜|酸甜|果茶`)},
	{"家常下饭", regexp.MustCompile(`咸鲜|浓郁|下饭|家常`)},
	{"猎奇混搭", regexp.MustCompile(`猎奇|混搭|脑洞|新品`)},
}

var reSpicy = regexp.MustCompile(`辣`)

// TasteService 口味画像
type TasteService struct {
	db         *store.DB
	minSamples int
	maxSamples int
}

// NewTasteService 构造
func NewTasteService(db *store.DB, minSamples, maxSamples int) *TasteService {
	return &TasteService{db: db, minSamples: minSamples, maxSamples: maxSamples}
}

type tasteAttrs struct {
	price       *float64
	tasteText   string
	canteenType int
	canteenName string
}

type tasteSample struct {
	attrs tasteAttrs
	dims  map[string]interface{}
}

func idsOf(set map[int64]bool) []int64 {
	out := make([]int64, 0, len(set))
	for id := range set {
		if id > 0 {
			out = append(out, id)
		}
	}
	return out
}

func (s *TasteService) loadDishMap(ids []int64) (map[int64]tasteAttrs, error) {
	out := map[int64]tasteAttrs{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(
		`SELECT d.id, d.price, d.taste_tags,
                s.id AS station_id, s.category AS station_category,
                c.id AS canteen_id, c.type AS canteen_type, c.name AS canteen_name,
                c.avg_price AS canteen_price
         FROM dish d
         JOIN station s ON s.id = d.station_id
         JOIN canteen c ON c.id = s.canteen_id
         WHERE d.id IN (`+placeholders(len(ids))+`)`, int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		var price *float64
		if p := asFloat(r["price"]); p > 0 {
			price = &p
		}
		out[asInt64(r["id"])] = tasteAttrs{
			price: price, tasteText: asString(r["taste_tags"]),
			canteenType: store.ToInt(r["canteen_type"]), canteenName: asString(r["canteen_name"]),
		}
	}
	return out, nil
}

func (s *TasteService) loadStationMap(ids []int64) (map[int64]tasteAttrs, error) {
	out := map[int64]tasteAttrs{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(
		`SELECT s.id, s.category,
                c.id AS canteen_id, c.type AS canteen_type, c.name AS canteen_name,
                c.avg_price AS canteen_price
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         WHERE s.id IN (`+placeholders(len(ids))+`)`, int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		var price *float64
		if p := asFloat(r["canteen_price"]); p > 0 {
			price = &p
		}
		out[asInt64(r["id"])] = tasteAttrs{
			price: price, tasteText: asString(r["category"]),
			canteenType: store.ToInt(r["canteen_type"]), canteenName: asString(r["canteen_name"]),
		}
	}
	return out, nil
}

func (s *TasteService) loadCanteenMap(ids []int64) (map[int64]tasteAttrs, error) {
	out := map[int64]tasteAttrs{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(
		"SELECT id, name, type, avg_price FROM canteen WHERE id IN ("+placeholders(len(ids))+")",
		int64Args(ids)...)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		var price *float64
		if p := asFloat(r["avg_price"]); p > 0 {
			price = &p
		}
		out[asInt64(r["id"])] = tasteAttrs{
			price: price, tasteText: "",
			canteenType: store.ToInt(r["type"]), canteenName: asString(r["name"]),
		}
	}
	return out, nil
}

// loadSamples 读取行为样本（评价 + 收藏；打卡只计样本量）
func (s *TasteService) loadSamples(userID int64) ([]tasteSample, int, error) {
	reviews, err := s.db.Query(
		`SELECT subject_type, subject_id, dimension_scores, tags
         FROM review WHERE user_id = ? AND status = 0
         ORDER BY created_at DESC LIMIT ?`, userID, s.maxSamples)
	if err != nil {
		return nil, 0, err
	}
	favorites, err := s.db.Query(
		"SELECT subject_type, subject_id FROM favorite WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
		userID, s.maxSamples)
	if err != nil {
		return nil, 0, err
	}

	dishIDs := map[int64]bool{}
	stationIDs := map[int64]bool{}
	canteenIDs := map[int64]bool{}
	collect := func(row store.Row) {
		typ := store.ToInt(row["subject_type"])
		id := asInt64(row["subject_id"])
		switch typ {
		case 0:
			dishIDs[id] = true
		case 1:
			stationIDs[id] = true
		case 2:
			canteenIDs[id] = true
		}
	}
	for _, r := range reviews {
		collect(r)
	}
	for _, r := range favorites {
		collect(r)
	}
	dishMap, err := s.loadDishMap(idsOf(dishIDs))
	if err != nil {
		return nil, 0, err
	}
	stationMap, err := s.loadStationMap(idsOf(stationIDs))
	if err != nil {
		return nil, 0, err
	}
	canteenMap, err := s.loadCanteenMap(idsOf(canteenIDs))
	if err != nil {
		return nil, 0, err
	}
	attrsOf := func(typ int, id int64) tasteAttrs {
		switch typ {
		case 0:
			return dishMap[id]
		case 1:
			return stationMap[id]
		}
		return canteenMap[id]
	}

	samples := make([]tasteSample, 0, len(reviews)+len(favorites))
	for _, r := range reviews {
		attrs := attrsOf(store.ToInt(r["subject_type"]), asInt64(r["subject_id"]))
		text := strings.TrimSpace(attrs.tasteText + " " + asString(r["tags"]))
		samples = append(samples, tasteSample{attrs: attrs, dims: parseJSONObject(r["dimension_scores"])})
		samples[len(samples)-1].attrs.tasteText = text
	}
	for _, r := range favorites {
		attrs := attrsOf(store.ToInt(r["subject_type"]), asInt64(r["subject_id"]))
		samples = append(samples, tasteSample{attrs: attrs, dims: map[string]interface{}{}})
	}

	checkInCount := 0
	if schema.HasTable(s.db, "check_in") {
		deleted := ""
		if schema.HasColumn(s.db, "check_in", "deleted_at") {
			deleted = " AND deleted_at IS NULL"
		}
		row, err := s.db.QueryOne("SELECT COUNT(*) c FROM check_in WHERE user_id = ?"+deleted, userID)
		if err != nil {
			return nil, 0, err
		}
		checkInCount = store.ToInt(row["c"])
	}
	return samples, checkInCount, nil
}

func topKey(tally map[string]int) interface{} {
	best := ""
	bestCount := 0
	for key, count := range tally {
		if count > bestCount {
			best = key
			bestCount = count
		}
	}
	if best == "" {
		return nil
	}
	return best
}

func avgOf(values []float64) *float64 {
	if len(values) == 0 {
		return nil
	}
	sum := 0.0
	for _, v := range values {
		sum += v
	}
	avg := sum / float64(len(values))
	return &avg
}

// Aggregate 五维聚合（纯函数）
func Aggregate(samples []tasteSample) map[string]interface{} {
	styleTally := map[string]int{}
	sceneTally := map[string]int{}
	prices := make([]float64, 0)
	queueScores := make([]float64, 0)
	spicyCount := 0
	for _, s := range samples {
		text := s.attrs.tasteText
		if reSpicy.MatchString(text) {
			spicyCount++
		}
		for _, rule := range styleRules {
			if rule.re.MatchString(text) {
				styleTally[rule.style]++
				break
			}
		}
		if scene, ok := canteenTypeLabel[s.attrs.canteenType]; ok {
			sceneTally[scene]++
		}
		if s.attrs.price != nil && *s.attrs.price > 0 {
			prices = append(prices, *s.attrs.price)
		}
		q := asFloat(s.dims["queue"])
		if q >= 1 && q <= 5 {
			queueScores = append(queueScores, q)
		}
	}
	total := len(samples)
	spicyRatio := 0.0
	if total > 0 {
		spicyRatio = float64(spicyCount) / float64(total)
	}
	spiceLevel := 1
	switch {
	case spicyRatio >= 0.6:
		spiceLevel = 5
	case spicyRatio >= 0.4:
		spiceLevel = 4
	case spicyRatio >= 0.2:
		spiceLevel = 3
	case spicyRatio > 0:
		spiceLevel = 2
	}

	avgPrice := avgOf(prices)
	spend := "均衡消费"
	if avgPrice != nil {
		switch {
		case *avgPrice <= 10:
			spend = "¥10 内精打细算"
		case *avgPrice <= 15:
			spend = "¥15 左右刚刚好"
		case *avgPrice <= 22:
			spend = "¥20 想吃点好的"
		default:
			spend = "遇到好吃的价格不限"
		}
	}
	queueAvg := avgOf(queueScores)
	queueTolerance := "待积累"
	if queueAvg != nil {
		switch {
		case *queueAvg >= 4.2:
			queueTolerance = "不愿排队"
		case *queueAvg >= 3.2:
			queueTolerance = "10 分钟内可以等"
		case *queueAvg >= 2.2:
			queueTolerance = "30 分钟看情况"
		default:
			queueTolerance = "愿意久等"
		}
	}
	tasteStyle := topKey(styleTally)
	if tasteStyle == nil {
		tasteStyle = "均衡多元"
	}
	commonScene := topKey(sceneTally)
	if commonScene == nil {
		commonScene = "待积累"
	}
	var avgPriceOut interface{}
	if avgPrice != nil {
		avgPriceOut = math.Round(*avgPrice*10) / 10
	}
	spicyRatioOut := 0.0
	if total > 0 {
		spicyRatioOut = math.Round(spicyRatio*100) / 100
	}
	return map[string]interface{}{
		"spice_level": spiceLevel, "taste_style": tasteStyle, "spend_tendency": spend,
		"common_scene": commonScene, "queue_tolerance": queueTolerance,
		"avg_price": avgPriceOut, "spicy_ratio": spicyRatioOut,
	}
}

// DimensionsOf 五维展示数组
func DimensionsOf(profile map[string]interface{}) []map[string]interface{} {
	level := store.ToInt(profile["spice_level"])
	labels := []string{"完全不辣", "微辣刚好", "中辣过瘾", "重辣才爽", "无辣不欢"}
	text := ""
	if level >= 1 && level <= 5 {
		text = labels[level-1]
	}
	return []map[string]interface{}{
		{"key": "spice_level", "label": "辣度偏好", "value": profile["spice_level"], "text": text},
		{"key": "taste_style", "label": "口味风格", "value": profile["taste_style"], "text": profile["taste_style"]},
		{"key": "spend_tendency", "label": "消费倾向", "value": profile["spend_tendency"], "text": profile["spend_tendency"]},
		{"key": "common_scene", "label": "常见场景", "value": profile["common_scene"], "text": profile["common_scene"]},
		{"key": "queue_tolerance", "label": "排队接受度", "value": profile["queue_tolerance"], "text": profile["queue_tolerance"]},
	}
}

func (s *TasteService) storedProfile(userID int64) (store.Row, error) {
	if !schema.HasTable(s.db, "taste_profile") {
		return nil, nil
	}
	deleted := ""
	if schema.HasColumn(s.db, "taste_profile", "deleted_at") {
		deleted = " AND deleted_at IS NULL"
	}
	return s.db.QueryOne("SELECT * FROM taste_profile WHERE user_id = ?"+deleted+" ORDER BY id DESC LIMIT 1", userID)
}

// GetProfile 查询我的口味画像（实时聚合）
func (s *TasteService) GetProfile(userID int64) (map[string]interface{}, error) {
	if !settingsAllowed(s.db, userID, "behavior_analysis_allowed") {
		return map[string]interface{}{
			"authorized": false, "enough": false, "sample_count": 0, "min_samples": s.minSamples,
			"message": "未授权行为分析，开启「行为数据授权」后可生成口味画像", "profile": nil,
			"dimensions": []interface{}{},
		}, nil
	}
	samples, checkInCount, err := s.loadSamples(userID)
	if err != nil {
		return nil, err
	}
	sampleCount := len(samples) + checkInCount
	stored, err := s.storedProfile(userID)
	if err != nil {
		return nil, err
	}
	enough := sampleCount >= s.minSamples
	base := map[string]interface{}{
		"authorized": true, "enough": enough, "sample_count": sampleCount,
		"min_samples": s.minSamples, "persisted": stored != nil,
	}
	if !enough {
		base["message"] = "口味画像数据还不够（已积累 " + itoaInt(sampleCount) + "/" + itoaInt(s.minSamples) + " 条行为），多点评或收藏几道菜后再来看看~"
		base["profile"] = nil
		base["dimensions"] = []interface{}{}
		return base, nil
	}
	profile := Aggregate(samples)
	profile["sample_count"] = sampleCount
	if stored != nil && asString(stored["mbti_code"]) != "" {
		profile["mbti_code"] = asString(stored["mbti_code"])
	} else {
		profile["mbti_code"] = nil
	}
	if stored != nil {
		profile["updated_at"] = stored["updated_at"]
	} else {
		profile["updated_at"] = nil
	}
	base["profile"] = profile
	base["dimensions"] = DimensionsOf(profile)
	return base, nil
}

// RefreshProfile 重新生成画像（可选保存 MBTI）
func (s *TasteService) RefreshProfile(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	var mbti interface{}
	if v := str(input["mbtiCode"]); strings.TrimSpace(v) != "" {
		up := strings.ToUpper(strings.TrimSpace(v))
		if !regexp.MustCompile(`^[A-Z]{4}$`).MatchString(up) {
			return nil, response.Invalid("MBTI 编码需为 4 位字母")
		}
		mbti = up
	}
	result, err := s.GetProfile(userID)
	if err != nil {
		return nil, err
	}
	if result["authorized"] != true || result["enough"] != true {
		return result, nil
	}
	if !schema.HasTable(s.db, "taste_profile") {
		result["persisted"] = false
		result["message"] = "画像已生成（画像表待建，暂不落库）"
		return result, nil
	}
	p, _ := result["profile"].(map[string]interface{})
	hasDeleted := schema.HasColumn(s.db, "taste_profile", "deleted_at")
	existing, err := s.db.QueryOne("SELECT * FROM taste_profile WHERE user_id = ? ORDER BY id DESC LIMIT 1", userID)
	if err != nil {
		return nil, err
	}
	row := map[string]interface{}{
		"spice_level": p["spice_level"], "taste_style": p["taste_style"],
		"spend_tendency": p["spend_tendency"], "common_scene": p["common_scene"],
		"queue_tolerance": p["queue_tolerance"],
	}
	if mbti != nil {
		row["mbti_code"] = mbti
	} else if existing != nil && asString(existing["mbti_code"]) != "" {
		row["mbti_code"] = asString(existing["mbti_code"])
	} else {
		row["mbti_code"] = nil
	}
	cols := make([]string, 0, len(row))
	keys := []string{"spice_level", "taste_style", "spend_tendency", "common_scene", "queue_tolerance", "mbti_code"}
	for _, k := range keys {
		if schema.HasColumn(s.db, "taste_profile", k) {
			cols = append(cols, k)
		}
	}
	if existing != nil {
		sets := make([]string, 0, len(cols)+1)
		args := make([]interface{}, 0, len(cols)+1)
		for _, c := range cols {
			sets = append(sets, c+" = ?")
			args = append(args, row[c])
		}
		if hasDeleted {
			sets = append(sets, "deleted_at = NULL")
		}
		args = append(args, existing["id"])
		if _, err := s.db.Exec("UPDATE taste_profile SET "+strings.Join(sets, ", ")+" WHERE id = ?", args...); err != nil {
			return nil, err
		}
	} else {
		names := append([]string{"user_id"}, cols...)
		holes := make([]string, len(names))
		args := make([]interface{}, 0, len(names))
		args = append(args, userID)
		for _, c := range cols {
			args = append(args, row[c])
		}
		for i := range holes {
			holes[i] = "?"
		}
		if _, err := s.db.Exec("INSERT INTO taste_profile ("+strings.Join(names, ", ")+") VALUES ("+strings.Join(holes, ", ")+")", args...); err != nil {
			return nil, err
		}
	}
	result["persisted"] = true
	p["mbti_code"] = row["mbti_code"]
	p["updated_at"] = timeNowISO()
	return result, nil
}

// DeleteProfile 删除画像（软删除优先）
func (s *TasteService) DeleteProfile(userID int64) (map[string]interface{}, error) {
	if !schema.HasTable(s.db, "taste_profile") {
		return map[string]interface{}{"deleted": 0, "persisted": false}, nil
	}
	var res sql.Result
	var err error
	var n int64
	if schema.HasColumn(s.db, "taste_profile", "deleted_at") {
		res, err = s.db.Exec("UPDATE taste_profile SET deleted_at = NOW() WHERE user_id = ? AND deleted_at IS NULL", userID)
	} else {
		res, err = s.db.Exec("DELETE FROM taste_profile WHERE user_id = ?", userID)
	}
	if err != nil {
		return nil, err
	}
	n, _ = res.RowsAffected()
	return map[string]interface{}{"deleted": n, "persisted": false}, nil
}

func timeNowISO() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}
