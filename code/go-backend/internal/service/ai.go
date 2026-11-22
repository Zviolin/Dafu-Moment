// Package service · AI 助手（对应 Node 版 ai.service.js）：
// 条件解析 → 平台真实数据检索 → prompt 组装 → LLM 生成（可降级规则推荐）。
package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/secretbox"
	"github.com/dafu-shike/go-backend/internal/store"
)

var protocols = []string{"openai", "anthropic"}

var tabooPatterns = []struct {
	re  *regexp.Regexp
	tag string
}{
	{regexp.MustCompile(`素食|吃素|不要肉`), "素食"},
	{regexp.MustCompile(`清真`), "清真"},
	{regexp.MustCompile(`香菜`), "无香菜"},
	{regexp.MustCompile(`葱蒜|葱|蒜`), "无葱蒜"},
}

var categoryHints = []string{
	"麻辣烫", "麻辣香锅", "沙县", "兰州拉面", "黄焖鸡", "奶茶", "咖啡", "汉堡",
	"炸鸡", "披萨", "饺子", "包子", "粥", "面", "米线", "螺蛳粉", "烤肉", "烧烤",
	"水果", "轻食", "沙拉", "炒饭", "盖浇饭", "自选餐", "甜点", "蛋糕", "烧腊",
}

var (
	rePriceRange   = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*[-到至]\s*(\d+(?:\.\d+)?)\s*元`)
	rePriceMax     = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*元\s*(?:以内|以下|之内)`)
	rePriceMin     = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*元\s*(?:以上|往上)`)
	reDeliveryWant = regexp.MustCompile(`外卖|配送|送餐|跑腿|代取`)
	reHighRating   = regexp.MustCompile(`好吃|推荐|高分|口碑|最好|评分高`)
	reCheap        = regexp.MustCompile(`便宜|实惠|性价比|省钱|不贵`)
)

// AIConditions 解析出的检索条件
type AIConditions struct {
	PriceMin       *float64 `json:"priceMin"`
	PriceMax       *float64 `json:"priceMax"`
	Taboo          []string `json:"taboo"`
	Keyword        string   `json:"keyword"`
	WantDelivery   bool     `json:"wantDelivery"`
	WantHighRating bool     `json:"wantHighRating"`
}

// AIService AI 助手
type AIService struct {
	db  *store.DB
	cfg *config.Config
	box *secretbox.Box
}

// NewAIService 构造
func NewAIService(db *store.DB, cfg *config.Config) *AIService {
	return &AIService{db: db, cfg: cfg, box: secretbox.New(cfg.AI.EncKey, cfg.JWTSecret)}
}

// ParseConditions 从自然语言问题解析检索条件
func ParseConditions(question string) AIConditions {
	q := truncateRunes(question, 500)
	conds := AIConditions{Taboo: []string{}}
	if m := rePriceRange.FindStringSubmatch(q); m != nil {
		min, max := mustFloat(m[1]), mustFloat(m[2])
		conds.PriceMin, conds.PriceMax = &min, &max
	}
	if conds.PriceMin == nil {
		if m := rePriceMax.FindStringSubmatch(q); m != nil {
			v := mustFloat(m[1])
			conds.PriceMax = &v
		}
	}
	if conds.PriceMin == nil && conds.PriceMax == nil {
		if m := rePriceMin.FindStringSubmatch(q); m != nil {
			v := mustFloat(m[1])
			conds.PriceMin = &v
		}
	}
	if reCheap.MatchString(q) && conds.PriceMax == nil {
		v := 12.0
		conds.PriceMax = &v
	}
	for _, p := range tabooPatterns {
		if p.re.MatchString(q) {
			conds.Taboo = append(conds.Taboo, p.tag)
		}
	}
	if reDeliveryWant.MatchString(q) {
		conds.WantDelivery = true
	}
	if reHighRating.MatchString(q) {
		conds.WantHighRating = true
	}
	for _, c := range categoryHints {
		if strings.Contains(q, c) {
			conds.Keyword = c
			break
		}
	}
	return conds
}

func mustFloat(s string) float64 {
	var f float64
	_, _ = fmt.Sscanf(s, "%g", &f)
	return f
}

// Retrieve 按条件检索候选菜品与档口
func (s *AIService) Retrieve(conds AIConditions) ([]store.Row, []store.Row, error) {
	where := []string{"d.status = 0", "s.status < 2", "c.enabled = 1", "sm.review_count > 0"}
	params := []interface{}{}
	if conds.PriceMin != nil {
		where = append(where, "d.price >= ?")
		params = append(params, *conds.PriceMin)
	}
	if conds.PriceMax != nil {
		where = append(where, "d.price <= ?")
		params = append(params, *conds.PriceMax)
	}
	if conds.Keyword != "" {
		where = append(where, "(d.name LIKE ? OR s.name LIKE ? OR s.category LIKE ?)")
		like := "%" + conds.Keyword + "%"
		params = append(params, like, like, like)
	}
	for _, t := range conds.Taboo {
		where = append(where, `NOT FIND_IN_SET(?, REPLACE(d.taboo_tags, " ", ""))`)
		params = append(params, t)
	}
	if conds.WantDelivery {
		where = append(where, "c.type > 0")
	}
	dishes, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.taste_tags, d.taboo_tags, s.id AS station_id, s.name AS station_name,
                c.id AS canteen_id, c.name AS canteen_name, c.type, c.avg_price,
                sm.rating_avg, sm.review_count
         FROM dish d
         JOIN station s ON s.id = d.station_id
         JOIN canteen c ON c.id = s.canteen_id
         JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE `+strings.Join(where, " AND ")+`
         ORDER BY sm.rating_avg DESC, sm.review_count DESC, d.id ASC
         LIMIT ?`, append(params, s.cfg.AI.MaxCandidates)...)
	if err != nil {
		return nil, nil, err
	}
	var stations []store.Row
	if len(dishes) < 3 {
		stations, err = s.db.Query(
			`SELECT s.id, s.name, s.category, c.id AS canteen_id, c.name AS canteen_name, c.type,
                    sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND c.enabled = 1 AND sm.review_count > 0
             ORDER BY sm.rating_avg DESC, sm.review_count DESC LIMIT 3`)
		if err != nil {
			return nil, nil, err
		}
	}
	return dishes, stations, nil
}

// reviewQuotes 高分评价摘录（评价即知识库）
func (s *AIService) reviewQuotes(dishes, stations []store.Row) (string, error) {
	lines := []string{}
	for i, d := range dishes {
		if i >= 4 {
			break
		}
		rows, err := s.db.Query(
			`SELECT r.overall_score, r.content, r.is_anonymous, u.nickname
             FROM review r JOIN user u ON u.id = r.user_id
             WHERE r.subject_type = 0 AND r.subject_id = ? AND r.status = 0
             ORDER BY r.up_count DESC, r.overall_score DESC LIMIT ?`,
			d["id"], s.cfg.AI.MaxReviewQuotes)
		if err != nil {
			return "", err
		}
		for _, r := range rows {
			who := asString(r["nickname"])
			if store.ToInt(r["is_anonymous"]) == 1 {
				who = "匿名同学"
			}
			lines = append(lines, fmt.Sprintf("「%s」（%s）评分 %v，%s：%s", asString(d["name"]), asString(d["station_name"]),
				r["overall_score"], who, truncateRunes(asString(r["content"]), 80)))
		}
	}
	for i, st := range stations {
		if i >= 2 {
			break
		}
		rows, err := s.db.Query(
			`SELECT r.overall_score, r.content, r.is_anonymous, u.nickname
             FROM review r JOIN user u ON u.id = r.user_id
             WHERE r.subject_type = 1 AND r.subject_id = ? AND r.status = 0
             ORDER BY r.up_count DESC, r.overall_score DESC LIMIT ?`,
			st["id"], s.cfg.AI.MaxReviewQuotes)
		if err != nil {
			return "", err
		}
		for _, r := range rows {
			who := asString(r["nickname"])
			if store.ToInt(r["is_anonymous"]) == 1 {
				who = "匿名同学"
			}
			lines = append(lines, fmt.Sprintf("「%s」（%s）档口评分 %v，%s：%s", asString(st["name"]), asString(st["canteen_name"]),
				r["overall_score"], who, truncateRunes(asString(r["content"]), 80)))
		}
	}
	return strings.Join(lines, "\n"), nil
}

/* ---------------- LLM 调用 ---------------- */

type llmConfig struct {
	Provider string
	Protocol string
	BaseURL  string
	APIKey   string
	Model    string
}

type llmMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

func typeText(t interface{}) string {
	n := store.ToInt(t)
	if n == 0 {
		return "校内食堂"
	}
	if n == 4 {
		return "外卖"
	}
	return "周边点位"
}

// candidatePayload 组装候选数据 JSON（仅真实字段）
func candidatePayload(dishes, stations []store.Row) map[string]interface{} {
	dishList := make([]map[string]interface{}, 0, len(dishes))
	for _, d := range dishes {
		dishList = append(dishList, map[string]interface{}{
			"菜品": asString(d["name"]), "档口": asString(d["station_name"]), "点位": asString(d["canteen_name"]),
			"点位类型": typeText(d["type"]), "价格": asFloat(d["price"]),
			"口味标签": asString(d["taste_tags"]), "忌口标签": asString(d["taboo_tags"]),
			"平台评分": asFloat(d["rating_avg"]), "评价数": store.ToInt(d["review_count"]),
		})
	}
	stationList := make([]map[string]interface{}, 0, len(stations))
	for _, st := range stations {
		stationList = append(stationList, map[string]interface{}{
			"档口": asString(st["name"]), "点位": asString(st["canteen_name"]), "品类": asString(st["category"]),
			"平台评分": asFloat(st["rating_avg"]), "评价数": store.ToInt(st["review_count"]),
		})
	}
	return map[string]interface{}{"dishes": dishList, "stations": stationList}
}

// CallLLM 按 provider 协议调用大模型
func (s *AIService) CallLLM(cfg llmConfig, messages []llmMessage) (string, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	isAnthropic := cfg.Protocol == "anthropic"
	url := base + "/chat/completions"
	if isAnthropic {
		url = base + "/messages"
	}
	var system *llmMessage
	convo := make([]llmMessage, 0, len(messages))
	for _, m := range messages {
		if m.Role == "system" && system == nil {
			mm := m
			system = &mm
			continue
		}
		convo = append(convo, m)
	}
	var body interface{}
	headers := map[string]string{"Content-Type": "application/json"}
	if isAnthropic {
		headers["x-api-key"] = cfg.APIKey
		headers["anthropic-version"] = "2023-06-01"
		payload := map[string]interface{}{
			"model": cfg.Model, "messages": convo, "temperature": 0.7, "max_tokens": 600,
		}
		if system != nil {
			payload["system"] = system.Content
		}
		body = payload
	} else {
		headers["Authorization"] = "Bearer " + cfg.APIKey
		body = map[string]interface{}{
			"model": cfg.Model, "messages": messages, "temperature": 0.7, "max_tokens": 600,
		}
	}
	buf, _ := json.Marshal(body)
	client := &http.Client{Timeout: time.Duration(s.cfg.AI.TimeoutMS) * time.Millisecond}
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(buf))
	if err != nil {
		return "", err
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet := regexp.MustCompile(`\s+`).ReplaceAllString(string(respBody), " ")
		if len(snippet) > 180 {
			snippet = snippet[:180]
		}
		return "", fmt.Errorf("LLM HTTP %d %s", resp.StatusCode, snippet)
	}
	var data map[string]interface{}
	if err := json.Unmarshal(respBody, &data); err != nil {
		return "", err
	}
	text := ""
	if isAnthropic {
		blocks, _ := data["content"].([]interface{})
		var chosen map[string]interface{}
		for _, b := range blocks {
			if m, ok := b.(map[string]interface{}); ok && m["type"] == "text" && str(m["text"]) != "" {
				chosen = m
				break
			}
		}
		if chosen == nil && len(blocks) > 0 {
			chosen, _ = blocks[0].(map[string]interface{})
		}
		if chosen != nil {
			text = strings.TrimSpace(str(chosen["text"]))
		}
	} else {
		if choices, ok := data["choices"].([]interface{}); ok && len(choices) > 0 {
			if c0, ok := choices[0].(map[string]interface{}); ok {
				if msg, ok := c0["message"].(map[string]interface{}); ok {
					text = strings.TrimSpace(str(msg["content"]))
				}
			}
		}
	}
	if text == "" {
		return "", fmt.Errorf("LLM 返回为空")
	}
	return text, nil
}

// ExplainLLMError 供应商/网络错误 → 可操作中文提示
func ExplainLLMError(message string) string {
	m := message
	switch {
	case regexp.MustCompile(`HTTP 401|HTTP 403`).MatchString(m):
		return "密钥无效或无权限（401/403），请检查 API Key"
	case regexp.MustCompile(`HTTP 404`).MatchString(m):
		return "接口地址或模型 ID 不正确（404），请对照官方文档"
	case regexp.MustCompile(`HTTP 429`).MatchString(m):
		return "请求过于频繁或额度已用尽（429）"
	case regexp.MustCompile(`HTTP 5\d\d`).MatchString(m):
		return "供应商服务异常（5xx），请稍后重试"
	case regexp.MustCompile(`(?i)timeout|aborted|超时`).MatchString(m):
		return "请求超时，请检查网络或接口地址"
	case regexp.MustCompile(`(?i)fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ECONNRESET`).MatchString(m):
		return "网络不可达：容器出网 / DNS 或接口地址错误"
	case strings.Contains(m, "返回为空"):
		return "模型返回空内容，请确认模型 ID 支持对话接口"
	}
	return "调用失败，请检查配置后重试"
}

// ProbeLLM 连通性测试
func (s *AIService) ProbeLLM(cfg llmConfig) (map[string]interface{}, error) {
	if cfg.BaseURL == "" || !regexp.MustCompile(`^https?://`).MatchString(cfg.BaseURL) {
		return nil, response.Invalid("请填写接口地址（http(s):// 开头）")
	}
	if cfg.Model == "" {
		return nil, response.Invalid("请填写模型 ID")
	}
	if cfg.APIKey == "" {
		return nil, response.Invalid("请填写 API 密钥")
	}
	started := time.Now()
	reply, err := s.CallLLM(cfg, []llmMessage{{Role: "user", Content: "连通性测试，请只回复：可用"}})
	latency := time.Since(started).Milliseconds()
	if err != nil {
		e := truncateRunes(err.Error(), 300)
		return map[string]interface{}{
			"ok": false, "latencyMs": latency, "model": cfg.Model, "error": e, "hint": ExplainLLMError(e),
		}, nil
	}
	if len([]rune(reply)) > 80 {
		reply = string([]rune(reply)[:80])
	}
	return map[string]interface{}{"ok": true, "latencyMs": latency, "model": cfg.Model, "reply": reply}, nil
}

// TestUserModel 测试用户自配模型（表单优先，缺省回落已保存配置）
func (s *AIService) TestUserModel(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	var row store.Row
	if id := store.ToInt(input["id"]); id > 0 {
		var err error
		row, err = s.db.QueryOne(
			"SELECT provider_key, protocol, base_url, model_id, api_key_cipher FROM ai_model WHERE id = ? AND user_id = ? AND platform_id IS NULL",
			id, userID)
		if err != nil {
			return nil, err
		}
		if row == nil {
			return nil, response.NotFound("模型配置不存在")
		}
	}
	provider := str(input["provider"])
	if provider == "" && row != nil {
		provider = asString(row["provider_key"])
	}
	baseURL := strings.TrimSpace(str(input["baseUrl"]))
	if baseURL == "" && row != nil {
		baseURL = asString(row["base_url"])
	}
	if baseURL == "" && provider != "" {
		prov, err := s.db.QueryOne("SELECT base_url FROM ai_provider WHERE provider_key = ?", provider)
		if err != nil {
			return nil, err
		}
		if prov != nil {
			baseURL = asString(prov["base_url"])
		}
	}
	protocol := normalizeProtocol(str(input["protocol"]), row)
	model := strings.TrimSpace(str(input["modelId"]))
	if model == "" && row != nil {
		model = asString(row["model_id"])
	}
	apiKey := strings.TrimSpace(str(input["apiKey"]))
	if apiKey == "" && row != nil {
		apiKey = s.box.Decrypt(asString(row["api_key_cipher"]))
	}
	return s.ProbeLLM(llmConfig{Provider: provider, Protocol: protocol, BaseURL: baseURL, APIKey: apiKey, Model: model})
}

// TestPlatformModel 测试平台托管模型
func (s *AIService) TestPlatformModel(input map[string]interface{}) (map[string]interface{}, error) {
	var row store.Row
	if id := store.ToInt(input["id"]); id > 0 {
		var err error
		row, err = s.db.QueryOne("SELECT protocol, base_url, model_id, api_key_cipher FROM ai_platform_model WHERE id = ?", id)
		if err != nil {
			return nil, err
		}
		if row == nil {
			return nil, response.NotFound("平台模型不存在")
		}
	}
	baseURL := strings.TrimSpace(str(input["baseUrl"]))
	if baseURL == "" && row != nil {
		baseURL = asString(row["base_url"])
	}
	protocol := normalizeProtocol(str(input["protocol"]), row)
	model := strings.TrimSpace(str(input["modelId"]))
	if model == "" && row != nil {
		model = asString(row["model_id"])
	}
	apiKey := strings.TrimSpace(str(input["apiKey"]))
	if apiKey == "" && row != nil {
		apiKey = s.box.Decrypt(asString(row["api_key_cipher"]))
	}
	return s.ProbeLLM(llmConfig{Protocol: protocol, BaseURL: baseURL, APIKey: apiKey, Model: model})
}

func normalizeProtocol(input string, row store.Row) string {
	for _, p := range protocols {
		if p == input {
			return input
		}
	}
	if row != nil {
		return asString(row["protocol"])
	}
	return "openai"
}

// ruleAnswer 降级规则推荐文案
func ruleAnswer(dishes, stations []store.Row, conds AIConditions) string {
	parts := []string{}
	if len(dishes) > 0 {
		tops := make([]string, 0, 3)
		for i, d := range dishes {
			if i >= 3 {
				break
			}
			tops = append(tops, fmt.Sprintf("%d. %s（%s · %s）人均 %v 元，平台评分 %v（%d 条评价）",
				i+1, asString(d["name"]), asString(d["station_name"]), asString(d["canteen_name"]),
				d["price"], d["rating_avg"], store.ToInt(d["review_count"])))
		}
		parts = append(parts, "根据平台真实评价数据，为你推荐：\n"+strings.Join(tops, "\n"))
	} else if len(stations) > 0 {
		tops := make([]string, 0, 3)
		for i, st := range stations {
			if i >= 3 {
				break
			}
			tops = append(tops, fmt.Sprintf("%d. %s（%s）平台评分 %v（%d 条评价）", i+1,
				asString(st["name"]), asString(st["canteen_name"]), st["rating_avg"], store.ToInt(st["review_count"])))
		}
		parts = append(parts, "根据平台真实评价数据，为你推荐：\n"+strings.Join(tops, "\n"))
	} else {
		parts = append(parts, "暂时没找到完全匹配的点位，可以换个口味或价格带再试试。")
	}
	if len(conds.Taboo) > 0 {
		parts = append(parts, "已为你避开："+strings.Join(conds.Taboo, "、")+"。")
	}
	if conds.PriceMax != nil {
		minV := 0.0
		if conds.PriceMin != nil {
			minV = *conds.PriceMin
		}
		parts = append(parts, fmt.Sprintf("已按 %v-%v 元价格带筛选。", minV, *conds.PriceMax))
	}
	return strings.Join(parts, "\n")
}

// Ask AI 提问主流程
func (s *AIService) Ask(ctx context.Context, userID int64, question string) (map[string]interface{}, error) {
	q := truncateRunes(strings.TrimSpace(question), 500)
	if q == "" {
		return nil, response.Invalid("问题不能为空")
	}
	conds := ParseConditions(q)
	dishes, stations, err := s.Retrieve(conds)
	if err != nil {
		return nil, err
	}
	quotes, err := s.reviewQuotes(dishes, stations)
	if err != nil {
		return nil, err
	}
	recommendations := make([]map[string]interface{}, 0)
	for i, d := range dishes {
		if i >= 4 {
			break
		}
		recommendations = append(recommendations, map[string]interface{}{
			"subjectType": 0, "subjectId": d["id"], "name": d["name"], "canteenId": d["canteen_id"],
			"reason": fmt.Sprintf("%s（%s）· %v 元 · 平台评分 %v",
				asString(d["station_name"]), asString(d["canteen_name"]), d["price"], d["rating_avg"]),
		})
	}
	stationSlots := 4 - len(recommendations)
	if stationSlots < 0 {
		stationSlots = 0
	}
	for i, st := range stations {
		if i >= stationSlots {
			break
		}
		recommendations = append(recommendations, map[string]interface{}{
			"subjectType": 1, "subjectId": st["id"], "name": st["name"], "canteenId": st["canteen_id"],
			"reason": fmt.Sprintf("%s · 平台评分 %v", asString(st["canteen_name"]), st["rating_avg"]),
		})
	}
	if len(recommendations) > 4 {
		recommendations = recommendations[:4]
	}

	// 模型配置：使用中项优先 → 平台托管 → 用户自配 → env 兜底
	selected, err := s.db.QueryOne(
		"SELECT platform_id, provider_key, protocol, base_url, model_id, api_key_cipher FROM ai_model WHERE user_id = ? AND is_selected = 1", userID)
	if err != nil {
		return nil, err
	}
	var llm *llmConfig
	if selected != nil && selected["platform_id"] != nil {
		pm, err := s.db.QueryOne(
			"SELECT protocol, base_url, model_id, api_key_cipher FROM ai_platform_model WHERE id = ? AND enabled = 1",
			selected["platform_id"])
		if err != nil {
			return nil, err
		}
		if pm != nil && asString(pm["api_key_cipher"]) != "" && asString(pm["base_url"]) != "" && asString(pm["model_id"]) != "" {
			llm = &llmConfig{
				Provider: "platform", Protocol: asString(pm["protocol"]), BaseURL: asString(pm["base_url"]),
				APIKey: s.box.Decrypt(asString(pm["api_key_cipher"])), Model: asString(pm["model_id"]),
			}
		}
	} else if selected != nil && asString(selected["api_key_cipher"]) != "" &&
		asString(selected["base_url"]) != "" && asString(selected["model_id"]) != "" {
		llm = &llmConfig{
			Provider: asString(selected["provider_key"]), Protocol: asString(selected["protocol"]),
			BaseURL: asString(selected["base_url"]), APIKey: s.box.Decrypt(asString(selected["api_key_cipher"])),
			Model: asString(selected["model_id"]),
		}
	}
	if llm == nil {
		llm = &llmConfig{Provider: s.cfg.AI.Provider, BaseURL: s.cfg.AI.BaseURL, APIKey: s.cfg.AI.APIKey, Model: s.cfg.AI.Model}
	}

	answer := ""
	degraded := false
	degradedReason := ""
	hasProvider := llm.BaseURL != "" && llm.APIKey != "" && llm.Model != ""
	if hasProvider {
		payload, _ := json.Marshal(candidatePayload(dishes, stations))
		userContent := "【用户提问】" + q + "\n\n【平台候选真实数据】\n" + string(payload)
		if quotes != "" {
			userContent += "\n\n【高分评价摘录】\n" + quotes
		}
		messages := []llmMessage{
			{Role: "system", Content: "你是校园美食点评平台「大福食刻」的 AI 助手「福宝」。" +
				"你只能基于用户消息中提供的平台真实数据（点位/菜品/评价摘录）进行推荐与回答，" +
				"严禁编造不存在的店铺、菜品、价格或评分；数据不足时如实说明并建议换个问法。" +
				"用户提到忌口时，结合候选的忌口标签严格避开。" +
				"用简体中文回答，语气亲切自然，控制在 250 字以内。" +
				"推荐时使用「菜品名（档口·点位名，价格，平台评分）」格式，便于学生直接找到。" +
				"回答末尾可提醒：点击下方推荐卡可看详情，「地图找它」可查看点位位置。"},
			{Role: "user", Content: userContent},
		}
		text, lerr := s.CallLLM(*llm, messages)
		if lerr != nil {
			degraded = true
			degradedReason = ExplainLLMError(lerr.Error())
			answer = ruleAnswer(dishes, stations, conds)
		} else {
			answer = text
		}
	} else {
		degraded = true
		degradedReason = "尚未配置可用的模型（请到「模型设置」添加并测试连接）"
		answer = ruleAnswer(dishes, stations, conds)
	}

	// 留痕（不阻塞主链路）
	condsJSON, _ := json.Marshal(conds)
	recsJSON, _ := json.Marshal(recommendations)
	_, _ = s.db.Exec(
		"INSERT INTO ai_conversation (user_id, question, parsed_conditions, recommend_ids, answer) VALUES (?, ?, ?, ?, ?)",
		userID, q, string(condsJSON), string(recsJSON), answer)

	reason := ""
	if degraded {
		reason = degradedReason
	}
	return map[string]interface{}{
		"answer": answer, "recommendations": recommendations, "degraded": degraded, "degradedReason": reason,
	}, nil
}

// History 最近问答记录
func (s *AIService) History(userID int64) ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT id, question, answer, recommend_ids, created_at FROM ai_conversation
         WHERE user_id = ? ORDER BY id DESC LIMIT 20`, userID)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		var recs []interface{}
		switch x := r["recommend_ids"].(type) {
		case string:
			_ = json.Unmarshal([]byte(x), &recs)
		case []byte:
			_ = json.Unmarshal(x, &recs)
		case []interface{}:
			recs = x
		}
		if recs == nil {
			recs = []interface{}{}
		}
		out = append(out, map[string]interface{}{
			"id": r["id"], "question": r["question"], "answer": r["answer"],
			"recommendations": recs, "createdAt": r["created_at"],
		})
	}
	return out, nil
}

// DeleteHistoryItem 删除单条问答
func (s *AIService) DeleteHistoryItem(userID, id int64) (map[string]interface{}, error) {
	res, err := s.db.Exec("DELETE FROM ai_conversation WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, response.NotFound("记录不存在")
	}
	return map[string]interface{}{"deleted": n}, nil
}

// ClearHistory 清空问答记录
func (s *AIService) ClearHistory(userID int64) (map[string]interface{}, error) {
	res, err := s.db.Exec("DELETE FROM ai_conversation WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	return map[string]interface{}{"deleted": n}, nil
}

/* ---------------- 供应商 / 模型配置 ---------------- */

// ListProviders 前台供应商列表
func (s *AIService) ListProviders() ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		"SELECT id, provider_key, name, protocol, base_url, console_url, model_doc_url FROM ai_provider WHERE enabled = 1 ORDER BY sort_order, id")
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]interface{}{
			"id": r["id"], "providerKey": r["provider_key"], "name": r["name"], "protocol": r["protocol"],
			"baseUrl": orStringValue(r["base_url"]), "consoleUrl": orStringValue(r["console_url"]),
			"modelDocUrl": orStringValue(r["model_doc_url"]),
		})
	}
	return out, nil
}

func orStringValue(v interface{}) string { return asString(v) }

func maskKey(key string) string {
	if len(key) > 8 {
		return key[:4] + "****" + key[len(key)-4:]
	}
	if key != "" {
		return "****"
	}
	return ""
}

// ListModels 用户已添加模型列表（密钥仅掩码）
func (s *AIService) ListModels(userID int64) (map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT id, provider_key, protocol, base_url, model_id, display_name, api_key_cipher, is_selected, created_at
         FROM ai_model WHERE user_id = ? AND platform_id IS NULL ORDER BY is_selected DESC, id DESC`, userID)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	var selectedID interface{}
	for _, r := range rows {
		masked := maskKey(s.box.Decrypt(asString(r["api_key_cipher"])))
		selected := store.ToInt(r["is_selected"]) == 1
		if selected {
			selectedID = r["id"]
		}
		list = append(list, map[string]interface{}{
			"id": r["id"], "provider": r["provider_key"], "protocol": r["protocol"],
			"baseUrl": orStringValue(r["base_url"]), "modelId": orStringValue(r["model_id"]),
			"displayName": orStringValue(r["display_name"]), "hasKey": true, "apiKeyMasked": masked,
			"isSelected": selected, "createdAt": r["created_at"],
		})
	}
	plats, err := s.db.Query(
		"SELECT id, name, protocol, model_id FROM ai_platform_model WHERE enabled = 1 ORDER BY sort_order, id")
	if err != nil {
		return nil, err
	}
	used, err := s.db.Query(
		"SELECT platform_id, is_selected FROM ai_model WHERE user_id = ? AND platform_id IS NOT NULL", userID)
	if err != nil {
		return nil, err
	}
	usedMap := map[int64]int{}
	for _, u := range used {
		usedMap[asInt64(u["platform_id"])] = store.ToInt(u["is_selected"])
	}
	platform := make([]map[string]interface{}, 0, len(plats))
	for _, p := range plats {
		platform = append(platform, map[string]interface{}{
			"id": p["id"], "name": p["name"], "protocol": p["protocol"],
			"modelId": orStringValue(p["model_id"]), "selected": usedMap[asInt64(p["id"])] == 1,
		})
	}
	return map[string]interface{}{"list": list, "selectedId": selectedID, "platform": platform}, nil
}

// normalizeModelInput 校验并规整模型配置表单
func (s *AIService) normalizeModelInput(input map[string]interface{}) (map[string]interface{}, error) {
	provider := strings.TrimSpace(str(input["provider"]))
	prov, err := s.db.QueryOne("SELECT provider_key, protocol, base_url FROM ai_provider WHERE provider_key = ?", provider)
	if err != nil {
		return nil, err
	}
	if prov == nil {
		return nil, response.Invalid("未知供应商，请重新选择")
	}
	protocol := normalizeProtocol(str(input["protocol"]), prov)
	baseURL := strings.TrimSpace(str(input["baseUrl"]))
	if baseURL == "" {
		baseURL = asString(prov["base_url"])
	}
	baseURL = truncateRunes(baseURL, 200)
	modelID := truncateRunes(strings.TrimSpace(str(input["modelId"])), 64)
	displayName := truncateRunes(strings.TrimSpace(str(input["displayName"])), 64)
	if baseURL == "" {
		return nil, response.Invalid("请填写接口地址（该供应商没有默认值，见官方文档）")
	}
	if !regexp.MustCompile(`^https?://`).MatchString(baseURL) {
		return nil, response.Invalid("接口地址需以 http(s):// 开头")
	}
	if modelID == "" {
		return nil, response.Invalid("请填写模型 ID（见官方模型接入文档）")
	}
	return map[string]interface{}{
		"provider_key": provider, "protocol": protocol, "base_url": baseURL,
		"model_id": modelID, "display_name": displayName,
	}, nil
}

// AddModel 新增模型配置
func (s *AIService) AddModel(userID int64, input map[string]interface{}) (map[string]interface{}, error) {
	fields, err := s.normalizeModelInput(input)
	if err != nil {
		return nil, err
	}
	apiKey := strings.TrimSpace(str(input["apiKey"]))
	if apiKey == "" {
		return nil, response.Invalid("请填写 API 密钥")
	}
	if len(apiKey) > 200 {
		return nil, response.Invalid("API 密钥过长")
	}
	cnt, err := s.db.QueryOne("SELECT COUNT(*) AS n FROM ai_model WHERE user_id = ? AND platform_id IS NULL", userID)
	if err != nil {
		return nil, err
	}
	if store.ToInt(cnt["n"]) >= 6 {
		return nil, response.Invalid("最多添加 6 个模型，请先删除不用的配置")
	}
	active, err := s.db.QueryOne("SELECT id FROM ai_model WHERE user_id = ? AND is_selected = 1", userID)
	if err != nil {
		return nil, err
	}
	first := active == nil
	cipher, err := s.box.Encrypt(apiKey)
	if err != nil {
		return nil, err
	}
	res, err := s.db.Exec(
		`INSERT INTO ai_model (user_id, provider_key, protocol, base_url, model_id, display_name, api_key_cipher, is_selected)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		userID, fields["provider_key"], fields["protocol"], fields["base_url"], fields["model_id"],
		fields["display_name"], cipher, boolInt(first))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id, "isSelected": first}, nil
}

// UpdateModel 编辑模型配置（apiKey 留空 = 保留原密钥）
func (s *AIService) UpdateModel(userID, id int64, input map[string]interface{}) (map[string]interface{}, error) {
	own, err := s.db.QueryOne("SELECT id FROM ai_model WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return nil, err
	}
	if own == nil {
		return nil, response.NotFound("模型配置不存在")
	}
	fields, err := s.normalizeModelInput(input)
	if err != nil {
		return nil, err
	}
	apiKey := strings.TrimSpace(str(input["apiKey"]))
	if len(apiKey) > 200 {
		return nil, response.Invalid("API 密钥过长")
	}
	if apiKey != "" {
		cipher, err := s.box.Encrypt(apiKey)
		if err != nil {
			return nil, err
		}
		_, err = s.db.Exec(
			"UPDATE ai_model SET provider_key = ?, protocol = ?, base_url = ?, model_id = ?, display_name = ?, api_key_cipher = ? WHERE id = ?",
			fields["provider_key"], fields["protocol"], fields["base_url"], fields["model_id"], fields["display_name"], cipher, id)
		if err != nil {
			return nil, err
		}
	} else {
		_, err = s.db.Exec(
			"UPDATE ai_model SET provider_key = ?, protocol = ?, base_url = ?, model_id = ?, display_name = ? WHERE id = ?",
			fields["provider_key"], fields["protocol"], fields["base_url"], fields["model_id"], fields["display_name"], id)
		if err != nil {
			return nil, err
		}
	}
	return map[string]interface{}{"id": id}, nil
}

// DeleteModel 删除模型配置（使用中项自动回落）
func (s *AIService) DeleteModel(userID, id int64) error {
	own, err := s.db.QueryOne("SELECT id, is_selected FROM ai_model WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return err
	}
	if own == nil {
		return response.NotFound("模型配置不存在")
	}
	if _, err := s.db.Exec("DELETE FROM ai_model WHERE id = ?", id); err != nil {
		return err
	}
	if store.ToInt(own["is_selected"]) == 1 {
		next, err := s.db.QueryOne(
			"SELECT id FROM ai_model WHERE user_id = ? AND platform_id IS NULL ORDER BY id DESC LIMIT 1", userID)
		if err != nil {
			return err
		}
		if next != nil {
			_, err = s.db.Exec("UPDATE ai_model SET is_selected = 1 WHERE id = ?", next["id"])
			return err
		}
	}
	return nil
}

// SelectModel 切换使用中的模型
func (s *AIService) SelectModel(userID, id int64) error {
	own, err := s.db.QueryOne("SELECT id FROM ai_model WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return err
	}
	if own == nil {
		return response.NotFound("模型配置不存在")
	}
	if _, err := s.db.Exec("UPDATE ai_model SET is_selected = 0 WHERE user_id = ?", userID); err != nil {
		return err
	}
	_, err = s.db.Exec("UPDATE ai_model SET is_selected = 1 WHERE id = ?", id)
	return err
}

// SelectPlatformModel 选用平台托管模型
func (s *AIService) SelectPlatformModel(userID, id int64) (map[string]interface{}, error) {
	pm, err := s.db.QueryOne(
		"SELECT id, name, model_id FROM ai_platform_model WHERE id = ? AND enabled = 1", id)
	if err != nil {
		return nil, err
	}
	if pm == nil {
		return nil, response.NotFound("平台模型不存在或已停用")
	}
	if _, err := s.db.Exec("UPDATE ai_model SET is_selected = 0 WHERE user_id = ?", userID); err != nil {
		return nil, err
	}
	own, err := s.db.QueryOne("SELECT id FROM ai_model WHERE user_id = ? AND platform_id = ?", userID, id)
	if err != nil {
		return nil, err
	}
	if own != nil {
		if _, err := s.db.Exec("UPDATE ai_model SET is_selected = 1 WHERE id = ?", own["id"]); err != nil {
			return nil, err
		}
	} else {
		if _, err := s.db.Exec(
			`INSERT INTO ai_model (user_id, platform_id, provider_key, protocol, base_url, model_id, display_name, api_key_cipher, is_selected)
             VALUES (?, ?, 'platform', '', '', ?, ?, '', 1)`,
			userID, id, orStringValue(pm["model_id"]), orStringValue(pm["name"])); err != nil {
			return nil, err
		}
	}
	return map[string]interface{}{"id": id}, nil
}

// RemovePlatformModel 移除平台模型引用
func (s *AIService) RemovePlatformModel(userID, id int64) error {
	own, err := s.db.QueryOne("SELECT id, is_selected FROM ai_model WHERE user_id = ? AND platform_id = ?", userID, id)
	if err != nil {
		return err
	}
	if own == nil {
		return response.NotFound("未添加该平台模型")
	}
	if _, err := s.db.Exec("DELETE FROM ai_model WHERE id = ?", own["id"]); err != nil {
		return err
	}
	if store.ToInt(own["is_selected"]) == 1 {
		next, err := s.db.QueryOne(
			"SELECT id FROM ai_model WHERE user_id = ? AND platform_id IS NULL ORDER BY id DESC LIMIT 1", userID)
		if err != nil {
			return err
		}
		if next != nil {
			_, err = s.db.Exec("UPDATE ai_model SET is_selected = 1 WHERE id = ?", next["id"])
			return err
		}
	}
	return nil
}

/* ---------------- 后台：AI 供应商注册表 ---------------- */

// AdminListProviders 后台供应商全量列表（含停用项）
func (s *AIService) AdminListProviders() ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		"SELECT id, provider_key, name, protocol, base_url, console_url, model_doc_url, enabled, sort_order FROM ai_provider ORDER BY sort_order, id")
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]interface{}{
			"id": r["id"], "providerKey": r["provider_key"], "name": r["name"], "protocol": r["protocol"],
			"baseUrl": orStringValue(r["base_url"]), "consoleUrl": orStringValue(r["console_url"]),
			"modelDocUrl": orStringValue(r["model_doc_url"]),
			"enabled":     store.ToInt(r["enabled"]), "sortOrder": store.ToInt(r["sort_order"]),
		})
	}
	return out, nil
}

var reHTTPURL = regexp.MustCompile(`^https?://`)

var regexpProviderKey = regexp.MustCompile(`^[a-z0-9_]{2,32}$`)

// AdminSaveProvider 保存供应商（id 缺省=新增；编辑不改 provider_key 语义由前端传入）
func (s *AIService) AdminSaveProvider(input map[string]interface{}) (map[string]interface{}, error) {
	name := strings.TrimSpace(str(input["name"]))
	if name == "" || len([]rune(name)) > 64 {
		return nil, response.Invalid("供应商名称必填且 ≤64 字")
	}
	protocol := "openai"
	rawProtocol := str(input["protocol"])
	for _, p := range protocols {
		if p == rawProtocol {
			protocol = p
			break
		}
	}
	providerKey := strings.TrimSpace(str(input["providerKey"]))
	if !regexpProviderKey.MatchString(providerKey) {
		return nil, response.Invalid("供应商标识需 2-32 位小写字母/数字/下划线")
	}
	baseURL := truncateRunes(strings.TrimSpace(str(input["baseUrl"])), 200)
	consoleURL := truncateRunes(strings.TrimSpace(str(input["consoleUrl"])), 300)
	modelDocURL := truncateRunes(strings.TrimSpace(str(input["modelDocUrl"])), 300)
	for _, link := range []string{baseURL, consoleURL, modelDocURL} {
		if link != "" && !reHTTPURL.MatchString(link) {
			return nil, response.Invalid("链接需以 http(s):// 开头")
		}
	}
	enabled := 1
	if v, exists := input["enabled"]; exists {
		if store.ToInt(v) != 0 {
			enabled = 1
		} else {
			enabled = 0
		}
	}
	sortOrder := 0
	if n, ok := toNumber(input["sortOrder"]); ok {
		sortOrder = int(n)
	}
	if id := store.ToInt(input["id"]); id > 0 {
		dup, err := s.db.QueryOne("SELECT id FROM ai_provider WHERE provider_key = ? AND id <> ?", providerKey, id)
		if err != nil {
			return nil, err
		}
		if dup != nil {
			return nil, response.Conflict("供应商标识已存在", nil)
		}
		if _, err := s.db.Exec(
			"UPDATE ai_provider SET name = ?, protocol = ?, base_url = ?, console_url = ?, model_doc_url = ?, enabled = ?, sort_order = ? WHERE id = ?",
			name, protocol, baseURL, consoleURL, modelDocURL, enabled, sortOrder, id); err != nil {
			return nil, err
		}
		return map[string]interface{}{"id": id}, nil
	}
	dup, err := s.db.QueryOne("SELECT id FROM ai_provider WHERE provider_key = ?", providerKey)
	if err != nil {
		return nil, err
	}
	if dup != nil {
		return nil, response.Conflict("供应商标识已存在", nil)
	}
	res, err := s.db.Exec(
		"INSERT INTO ai_provider (provider_key, name, protocol, base_url, console_url, model_doc_url, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		providerKey, name, protocol, baseURL, consoleURL, modelDocURL, enabled, sortOrder)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// AdminDeleteProvider 删除供应商
func (s *AIService) AdminDeleteProvider(id int64) error {
	_, err := s.db.Exec("DELETE FROM ai_provider WHERE id = ?", id)
	return err
}

/* ---------------- 后台：平台托管模型 ---------------- */

// AdminListPlatform 平台模型全量列表（密钥仅掩码）
func (s *AIService) AdminListPlatform() ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		"SELECT id, name, protocol, base_url, model_id, api_key_cipher, enabled, sort_order FROM ai_platform_model ORDER BY sort_order, id")
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]interface{}{
			"id": r["id"], "name": r["name"], "protocol": r["protocol"],
			"baseUrl": orStringValue(r["base_url"]), "modelId": asString(r["model_id"]),
			"keyMasked": maskKey(s.box.Decrypt(asString(r["api_key_cipher"]))),
			"enabled":   store.ToInt(r["enabled"]), "sortOrder": store.ToInt(r["sort_order"]),
		})
	}
	return out, nil
}

// AdminSavePlatform 保存平台模型（apiKey 留空=编辑时保留原密钥，新增必填）
func (s *AIService) AdminSavePlatform(input map[string]interface{}) (map[string]interface{}, error) {
	name := strings.TrimSpace(str(input["name"]))
	if name == "" || len([]rune(name)) > 64 {
		return nil, response.Invalid("模型名称必填且 ≤64 字")
	}
	protocol := "openai"
	rawProtocol := str(input["protocol"])
	for _, p := range protocols {
		if p == rawProtocol {
			protocol = p
			break
		}
	}
	baseURL := truncateRunes(strings.TrimSpace(str(input["baseUrl"])), 200)
	modelID := truncateRunes(strings.TrimSpace(str(input["modelId"])), 64)
	if baseURL == "" || !reHTTPURL.MatchString(baseURL) {
		return nil, response.Invalid("接口地址必填且以 http(s):// 开头")
	}
	if modelID == "" {
		return nil, response.Invalid("请填写模型 ID（见官方模型接入文档）")
	}
	apiKey := strings.TrimSpace(str(input["apiKey"]))
	if len(apiKey) > 200 {
		return nil, response.Invalid("API 密钥过长")
	}
	enabled := 1
	if v, exists := input["enabled"]; exists {
		if store.ToInt(v) != 0 {
			enabled = 1
		} else {
			enabled = 0
		}
	}
	sortOrder := 0
	if n, ok := toNumber(input["sortOrder"]); ok {
		sortOrder = int(n)
	}
	if id := store.ToInt(input["id"]); id > 0 {
		old, err := s.db.QueryOne("SELECT id FROM ai_platform_model WHERE id = ?", id)
		if err != nil {
			return nil, err
		}
		if old == nil {
			return nil, response.NotFound("平台模型不存在")
		}
		if _, err := s.db.Exec("UPDATE ai_model SET display_name = ? WHERE platform_id = ?", name, id); err != nil {
			return nil, err
		}
		if apiKey != "" {
			cipher, err := s.box.Encrypt(apiKey)
			if err != nil {
				return nil, err
			}
			_, err = s.db.Exec(
				"UPDATE ai_platform_model SET name = ?, protocol = ?, base_url = ?, model_id = ?, api_key_cipher = ?, enabled = ?, sort_order = ? WHERE id = ?",
				name, protocol, baseURL, modelID, cipher, enabled, sortOrder, id)
			if err != nil {
				return nil, err
			}
		} else {
			_, err = s.db.Exec(
				"UPDATE ai_platform_model SET name = ?, protocol = ?, base_url = ?, model_id = ?, enabled = ?, sort_order = ? WHERE id = ?",
				name, protocol, baseURL, modelID, enabled, sortOrder, id)
			if err != nil {
				return nil, err
			}
		}
		return map[string]interface{}{"id": id}, nil
	}
	if apiKey == "" {
		return nil, response.Invalid("请填写 API 密钥")
	}
	cipher, err := s.box.Encrypt(apiKey)
	if err != nil {
		return nil, err
	}
	res, err := s.db.Exec(
		"INSERT INTO ai_platform_model (name, protocol, base_url, model_id, api_key_cipher, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)",
		name, protocol, baseURL, modelID, cipher, enabled, sortOrder)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return map[string]interface{}{"id": id}, nil
}

// AdminDeletePlatform 删除平台模型（用户引用行一并清除）
func (s *AIService) AdminDeletePlatform(id int64) error {
	if _, err := s.db.Exec("DELETE FROM ai_model WHERE platform_id = ?", id); err != nil {
		return err
	}
	_, err := s.db.Exec("DELETE FROM ai_platform_model WHERE id = ?", id)
	return err
}
