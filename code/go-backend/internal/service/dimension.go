// Package service 业务层。与 Node 版 backend/src/services/*.js 一一对应。
package service

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

// safeKey 维度 key 白名单（拼进 SQL 的 JSON 路径，防注入）
var safeKey = regexp.MustCompile(`^[a-z][a-z0-9_]{0,29}$`)

// Dimension 评分维度（字段名保持与 Node 版 API 输出一致）
type Dimension struct {
	ID              interface{} `json:"id"`
	Key             string      `json:"key"`
	Name            string      `json:"name"`
	ApplicableTypes []int       `json:"applicableTypes"`
	Weight          float64     `json:"weight"`
	Sort            interface{} `json:"sort"`
}

// DimensionService 维度配置服务（带 60s 内存缓存，与 Node 版同口径）
type DimensionService struct {
	db *store.DB

	mu      sync.RWMutex
	cache   []Dimension
	cacheAt time.Time
	ttl     time.Duration
}

// NewDimensionService 构造
func NewDimensionService(db *store.DB) *DimensionService {
	return &DimensionService{db: db, ttl: 60 * time.Second}
}

// All 读取全部维度（带缓存）
func (s *DimensionService) All() ([]Dimension, error) {
	s.mu.RLock()
	if s.cache != nil && time.Since(s.cacheAt) < s.ttl {
		rows := s.cache
		s.mu.RUnlock()
		return rows, nil
	}
	s.mu.RUnlock()

	rows, err := s.db.Query(
		"SELECT id, dimension_key, dimension_name, applicable_types, weight, sort FROM review_dimension ORDER BY sort, id",
	)
	if err != nil {
		return nil, err
	}

	dims := make([]Dimension, 0, len(rows))
	for _, r := range rows {
		d := Dimension{
			ID:     r["id"],
			Key:    asString(r["dimension_key"]),
			Name:   asString(r["dimension_name"]),
			Weight: asFloat(r["weight"]),
			Sort:   r["sort"],
		}
		d.ApplicableTypes = parseIntArray(r["applicable_types"])
		dims = append(dims, d)
	}

	s.mu.Lock()
	s.cache = dims
	s.cacheAt = time.Now()
	s.mu.Unlock()

	return dims, nil
}

// ForType 按点位类型取适用维度
func (s *DimensionService) ForType(canteenType int) ([]Dimension, error) {
	all, err := s.All()
	if err != nil {
		return nil, err
	}
	out := make([]Dimension, 0, len(all))
	for _, d := range all {
		for _, t := range d.ApplicableTypes {
			if t == canteenType {
				out = append(out, d)
				break
			}
		}
	}
	return out, nil
}

// WithData 只保留评价数据里真实存在的维度（排序条用）。
// 规则：review_summary.dim_sums 中该维度求和 > 0 才展示，避免后台配了但无人评过的维度出现。
// 与 Node 版 dims_with_data 完全一致（含出错时回退全量）。
func (s *DimensionService) WithData(dims []Dimension) []Dimension {
	if len(dims) == 0 {
		return dims
	}
	keys := make([]string, 0, len(dims))
	for _, d := range dims {
		if safeKey.MatchString(d.Key) {
			keys = append(keys, d.Key)
		}
	}
	if len(keys) == 0 {
		return dims
	}
	cols := make([]string, len(keys))
	for i, k := range keys {
		cols[i] = fmt.Sprintf(
			"SUM(COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(dim_sums, '$.%s')) AS DECIMAL(12,2)), 0)) AS `%s`", k, k)
	}
	row, err := s.db.QueryOne("SELECT " + strings.Join(cols, ", ") + " FROM review_summary")
	if err != nil || row == nil {
		return dims
	}
	out := make([]Dimension, 0, len(dims))
	for _, d := range dims {
		if !containsStr(keys, d.Key) {
			continue
		}
		if asFloat(row[d.Key]) > 0 {
			out = append(out, d)
		}
	}
	return out
}

// ValidateAndScore 校验分项得分并计算加权总分（与 Node 的 validate_and_score 一致）
// 规则：提交的维度键集合必须与该点位类型的适用维度完全一致（必填齐 + 禁填拒）
// overall = Σ(score×weight)/Σweight，四舍五入到 0.1，clamp 1.0-5.0
func (s *DimensionService) ValidateAndScore(canteenType int, input map[string]interface{}) (float64, map[string]interface{}, error) {
	dims, err := s.ForType(canteenType)
	if err != nil {
		return 0, nil, err
	}
	if len(dims) == 0 {
		return 0, nil, response.Invalid("该点位类型未配置评分维度")
	}
	if input == nil {
		input = map[string]interface{}{}
	}
	scores := make(map[string]interface{}, len(dims))
	allowed := make(map[string]bool, len(dims))
	var sumW, sumSW float64
	for _, d := range dims {
		v := jsNumber(input[d.Key])
		if v != math.Trunc(v) || v < 1 || v > 5 {
			return 0, nil, response.Invalid("分项「" + d.Name + "」需为 1-5 的整数")
		}
		scores[d.Key] = int(v)
		allowed[d.Key] = true
		sumW += d.Weight
		sumSW += v * d.Weight
	}
	// 禁填维度校验：提交了不适用的键直接拒绝
	all, err := s.All()
	if err != nil {
		return 0, nil, err
	}
	for k := range input {
		if allowed[k] {
			continue
		}
		for _, d := range all {
			if d.Key == k {
				return 0, nil, response.Invalid("分项「" + d.Name + "」不适用于该点位类型")
			}
		}
	}
	overall := math.Round(sumSW/sumW*10) / 10
	if overall < 1 {
		overall = 1
	}
	if overall > 5 {
		overall = 5
	}
	return overall, scores, nil
}

// jsNumber 模拟 JS 的 Number() 语义（bool/null 参与评分表单时与 Node 一致）
func jsNumber(v interface{}) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	}
	return asFloat(v)
}

func containsStr(list []string, v string) bool {
	for _, it := range list {
		if it == v {
			return true
		}
	}
	return false
}

// Public 输出投影：API 只暴露 {id,key,name,weight,sort}（与 Node 路由的 map 一致，不泄露 applicableTypes）
func Public(dims []Dimension) []map[string]interface{} {
	out := make([]map[string]interface{}, 0, len(dims))
	for _, d := range dims {
		out = append(out, map[string]interface{}{
			"id":     d.ID,
			"key":    d.Key,
			"name":   d.Name,
			"weight": d.Weight,
			"sort":   d.Sort,
		})
	}
	return out
}

// ClearCache 后台增删改维度后调用
func (s *DimensionService) ClearCache() {
	s.mu.Lock()
	s.cache = nil
	s.mu.Unlock()
}

// parseIntArray 兼容 JSON 字符串与已解析数组两种形态
func parseIntArray(v interface{}) []int {
	var arr []interface{}
	switch x := v.(type) {
	case []byte:
		_ = json.Unmarshal(x, &arr)
	case string:
		_ = json.Unmarshal([]byte(x), &arr)
	case []interface{}:
		arr = x
	default:
		return []int{}
	}
	out := make([]int, 0, len(arr))
	for _, it := range arr {
		out = append(out, int(asFloat(it)))
	}
	return out
}

func asString(v interface{}) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	if b, ok := v.([]byte); ok {
		return string(b)
	}
	return ""
}

func asFloat(v interface{}) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case float32:
		return float64(x)
	case int64:
		return float64(x)
	case int:
		return float64(x)
	case []byte:
		var f float64
		_, _ = jsonNumber(string(x), &f)
		return f
	case string:
		var f float64
		_, _ = jsonNumber(x, &f)
		return f
	}
	return 0
}

func asInt(v interface{}) int {
	return int(asFloat(v))
}

// jsonNumber 简单数字解析（避免额外依赖）
func jsonNumber(s string, f *float64) (int, error) {
	var n float64
	var i int
	neg := false
	if s == "" {
		return 0, nil
	}
	if s[0] == '-' {
		neg = true
		s = s[1:]
	}
	dot := false
	scale := 1.0
	for ; i < len(s); i++ {
		c := s[i]
		if c == '.' {
			if dot {
				break
			}
			dot = true
			continue
		}
		if c < '0' || c > '9' {
			break
		}
		d := float64(c - '0')
		if dot {
			scale /= 10
			n += d * scale
		} else {
			n = n*10 + d
		}
	}
	if neg {
		n = -n
	}
	*f = n
	return i, nil
}

/* ---------------- 后台维度维护（对应 Node 版 create/update/delete_dimension） ---------------- */

// normalizeDimensionConfig 名称/适用类型/权重/排序号规范化（后台新增与编辑共用）
func normalizeDimensionConfig(input map[string]interface{}) (string, []int, float64, int, error) {
	name := strings.TrimSpace(asString(input["name"]))
	if name == "" {
		return "", nil, 0, 0, response.Invalid("维度名称必填")
	}
	if len([]rune(name)) > 20 {
		return "", nil, 0, 0, response.Invalid("维度名称不超过 20 字")
	}
	types := []int{}
	seen := map[int]bool{}
	if arr, ok := input["applicableTypes"].([]interface{}); ok {
		for _, it := range arr {
			n := int(asFloat(it))
			if n >= 0 && n <= 4 && !seen[n] {
				seen[n] = true
				types = append(types, n)
			}
		}
	}
	if len(types) == 0 {
		return "", nil, 0, 0, response.Invalid("至少选择一个适用点位类型")
	}
	weight, ok := toNumber(input["weight"])
	if !ok || weight <= 0 || weight > 10 {
		return "", nil, 0, 0, response.Invalid("权重需为 0-10 之间的数字")
	}
	sortN, ok := toNumber(input["sort"])
	if !ok || sortN != math.Trunc(sortN) || sortN < 0 || sortN > 999 {
		return "", nil, 0, 0, response.Invalid("排序号需为 0-999 的整数")
	}
	return name, types, weight, int(sortN), nil
}

// CreateDimension 后台新增排序维度（key 创建后不可改）
func (s *DimensionService) CreateDimension(input map[string]interface{}) (map[string]interface{}, error) {
	key := strings.TrimSpace(asString(input["key"]))
	if !safeKey.MatchString(key) {
		return nil, response.Invalid("维度 key 需小写字母开头，仅字母/数字/下划线")
	}
	dup, err := s.db.QueryOne("SELECT id FROM review_dimension WHERE dimension_key = ?", key)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("该维度 key 已存在", nil)
	}
	name, types, weight, sortN, err := normalizeDimensionConfig(input)
	if err != nil {
		return nil, err
	}
	typesJSON, _ := json.Marshal(types)
	res, err := s.db.Exec(
		"INSERT INTO review_dimension (dimension_key, dimension_name, applicable_types, weight, sort) VALUES (?, ?, ?, ?, ?)",
		key, name, string(typesJSON), weight, sortN)
	if err != nil {
		return nil, err
	}
	s.ClearCache()
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// UpdateDimension 后台编辑排序维度（key 不可改）
func (s *DimensionService) UpdateDimension(id int64, input map[string]interface{}) error {
	row, err := s.db.QueryOne("SELECT id FROM review_dimension WHERE id = ?", id)
	if err != nil {
		return err
	}
	if row == nil {
		return response.NotFound("维度不存在")
	}
	name, types, weight, sortN, err := normalizeDimensionConfig(input)
	if err != nil {
		return err
	}
	typesJSON, _ := json.Marshal(types)
	if _, err := s.db.Exec(
		"UPDATE review_dimension SET dimension_name = ?, applicable_types = ?, weight = ?, sort = ? WHERE id = ?",
		name, string(typesJSON), weight, sortN, id); err != nil {
		return err
	}
	s.ClearCache()
	return nil
}

// DeleteDimension 后台删除排序维度（历史 dim_sums 保留）
func (s *DimensionService) DeleteDimension(id int64) error {
	if _, err := s.db.Exec("DELETE FROM review_dimension WHERE id = ?", id); err != nil {
		return err
	}
	s.ClearCache()
	return nil
}
