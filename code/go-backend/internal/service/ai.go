// Package service · AI 助手（对应 Node 版 ai.service.js）：
// 条件解析 → 平台真实数据检索 → prompt 组装 → LLM 生成（可降级规则推荐）。
package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/ai"
	"github.com/dafu-shike/go-backend/internal/ai/guardrails"
	"github.com/dafu-shike/go-backend/internal/ai/intent"
	"github.com/dafu-shike/go-backend/internal/ai/memory"
	"github.com/dafu-shike/go-backend/internal/ai/retrieval"
	"github.com/dafu-shike/go-backend/internal/ai/router"
	"github.com/dafu-shike/go-backend/internal/ai/tools"
	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/secretbox"
	"github.com/dafu-shike/go-backend/internal/store"
)

var protocols = []string{"openai", "anthropic"}

// AIService AI 助手
type AIService struct {
	chain router.Chain
	db    *store.DB
	cfg   *config.Config
	box   *secretbox.Box
}

// NewAIService 构造
func NewAIService(db *store.DB, cfg *config.Config) *AIService {
	return &AIService{db: db, cfg: cfg, box: secretbox.New(cfg.AI.EncKey, cfg.JWTSecret)}
}

type AIConditions = intent.AIConditions

// ParseConditions 从自然语言问题解析检索条件
func ParseConditions(question string) AIConditions { return intent.ParseConditions(question) }

// Retrieve 按条件检索候选菜品与档口
func (s *AIService) Retrieve(c AIConditions) ([]store.Row, []store.Row, error) {
	return retrieval.Search(context.Background(), s.db, s.cfg.AI.MaxCandidates, c)
}

// reviewQuotes excludes personal identifiers and never sends raw database rows upstream.
func (s *AIService) reviewQuotes(ctx context.Context, r *tools.Registry, dishes, stations []store.Row) (string, error) {
	var lines []string
	for kind, rows := range [][]store.Row{dishes, stations} {
		for i, d := range rows {
			if i >= 4 {
				break
			}
			quotes, err := r.Run(ctx, tools.Quotes, tools.Args{Kind: kind, ID: store.ToInt(d["id"]), Limit: s.cfg.AI.MaxReviewQuotes})
			if err != nil {
				return "", err
			}
			for _, q := range quotes {
				lines = append(lines, fmt.Sprintf("候选%d，%v分：%s", i+1, q["overall_score"], asString(q["content"])))
			}
		}
	}
	return strings.Join(lines, "\n"), nil
}

/* ---------------- LLM 调用 ---------------- */

type llmConfig = router.Config
type llmMessage = router.Message

func (s *AIService) CallLLM(cfg llmConfig, messages []llmMessage) (string, error) {
	return router.Call(context.Background(), time.Duration(s.cfg.AI.TimeoutMS)*time.Millisecond, cfg, messages)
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
	case regexp.MustCompile(`(?i)timeout|deadline exceeded|aborted|超时`).MatchString(m):
		return "请求超时，请检查网络或接口地址"
	case regexp.MustCompile(`(?i)fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ECONNRESET`).MatchString(m):
		return "网络不可达：容器出网 / DNS 或接口地址错误"
	case strings.Contains(m, "返回为空"):
		return "模型返回空内容，请确认模型 ID 支持对话接口"
	}
	if strings.Contains(message, "熔断") {
		return "模型连续失败，已暂停调用，请稍后重试"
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
			tops = append(tops, fmt.Sprintf("%d. %s（%s · %s）约 %v 元，平台评分 %v（%d 条评价）",
				i+1, asString(d["name"]), asString(d["station_name"]), asString(d["canteen_name"]),
				d["price"], d["rating_avg"], store.ToInt(d["review_count"])))
		}
		parts = append(parts, "根据平台评分推荐（含演示样本，价格仅供参考）：\n"+strings.Join(tops, "\n"))
	} else if len(stations) > 0 {
		tops := make([]string, 0, 3)
		for i, st := range stations {
			if i >= 3 {
				break
			}
			tops = append(tops, fmt.Sprintf("%d. %s（%s）平台评分 %v（%d 条评价）", i+1,
				asString(st["name"]), asString(st["canteen_name"]), st["rating_avg"], store.ToInt(st["review_count"])))
		}
		parts = append(parts, "根据平台评分推荐（含演示样本，价格仅供参考）：\n"+strings.Join(tops, "\n"))
	} else if len(conds.ExcludeIDs) > 0 {
		parts = append(parts, "平台内符合该条件的推荐已经全部展示过了，可以换个口味或价格带再试试。")
	} else if conds.Keyword != "" {
		parts = append(parts, fmt.Sprintf("由于目前的数据库限制，暂未收录「%s」相关的评论数据，可以换个品类或换个问法再试试。", conds.Keyword))
	} else {
		parts = append(parts, "暂时没找到完全匹配的点位，可以换个口味或价格带再试试。")
	}
	if len(conds.Taboo) > 0 {
		parts = append(parts, "所需标签："+strings.Join(conds.Taboo, "、")+"。")
	}
	if conds.PriceMax != nil {
		minV := 0.0
		if conds.PriceMin != nil {
			minV = *conds.PriceMin
		}
		parts = append(parts, fmt.Sprintf("已按 %v-%v 元价格带筛选。", minV, *conds.PriceMax))
	}
	return truncateRunes(strings.Join(parts, "\n"), 250)
}

// modelTargets uses only models explicitly added by this user and the configured deployment fallback.
func (s *AIService) modelTargets(ctx context.Context, uid int64) ([]router.Target, error) {
	rows, err := s.db.RowsContext(ctx, `SELECT a.id,a.platform_id,a.provider_key,
 IF(a.platform_id IS NULL,a.protocol,p.protocol) AS protocol,
 IF(a.platform_id IS NULL,a.base_url,p.base_url) AS base_url,
 IF(a.platform_id IS NULL,a.model_id,p.model_id) AS model_id,
 IF(a.platform_id IS NULL,a.api_key_cipher,p.api_key_cipher) AS cipher
 FROM ai_model a LEFT JOIN ai_platform_model p ON p.id=a.platform_id AND p.enabled=1
 WHERE a.user_id=? AND (a.platform_id IS NULL OR p.id IS NOT NULL)
 ORDER BY a.is_selected DESC,(a.platform_id IS NOT NULL) DESC,a.id DESC LIMIT 12`, uid)
	if err != nil {
		return nil, err
	}
	targets := []router.Target{}
	add := func(scope string, c router.Config) {
		if c.Model != "" && c.BaseURL != "" && c.APIKey != "" {
			targets = append(targets, router.Target{Scope: scope, Config: c})
		}
	}
	for _, r := range rows {
		add(fmt.Sprintf("model-%v", r["id"]), router.Config{Protocol: asString(r["protocol"]), Provider: asString(r["provider_key"]), BaseURL: asString(r["base_url"]), Model: asString(r["model_id"]), APIKey: s.box.Decrypt(asString(r["cipher"]))})
	}
	add("env", router.Config{Provider: s.cfg.AI.Provider, Protocol: s.cfg.AI.Provider, BaseURL: s.cfg.AI.BaseURL, Model: s.cfg.AI.Model, APIKey: s.cfg.AI.APIKey})
	return targets, nil
}

// Ask AI 提问主流程
func (s *AIService) Ask(ctx context.Context, userID int64, question string) (map[string]interface{}, error) {
	return s.AskWithPrevious(ctx, userID, question, "")
}

func (s *AIService) AskWithPrevious(ctx context.Context, userID int64, question, previous string) (map[string]interface{}, error) {
	q := truncateRunes(strings.TrimSpace(question), 500)
	if q == "" {
		return nil, response.Invalid("问题不能为空")
	}
	started := time.Now()
	traceID := randomUUID()
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	conds, missing, err := memory.Resolve(ctx, s.db, userID, previous, q, ParseConditions(q))
	if err != nil {
		return nil, err
	}
	if missing || (conds.PriceMin != nil && conds.PriceMax != nil && *conds.PriceMin > *conds.PriceMax) {
		msg := "想了解哪道菜？可以发菜名，或从推荐卡里选一道。"
		if !missing {
			msg = "预算范围好像写反了，想按哪个价格区间找呢？"
		}
		return map[string]interface{}{"answer": msg, "recommendations": []any{}, "degraded": true, "degradedReason": "还需要确认一个条件"}, nil
	}
	registry := tools.New(s.db, userID)
	obs, err := ai.Search(ctx, registry, q, conds, s.cfg.AI.MaxCandidates)
	if err != nil {
		return nil, err
	}
	dishes, stations := obs.Dishes, obs.Stations
	targets, err := s.modelTargets(ctx, userID)
	if err != nil {
		return nil, err
	}
	answer := ""
	degraded := false
	degradedReason := ""
	hasProvider := len(targets) > 0
	if obs.LocalAnswer != "" {
		answer = obs.LocalAnswer
	} else if hasProvider && len(dishes)+len(stations) > 0 {
		quotes, err := s.reviewQuotes(ctx, registry, dishes, stations)
		if err != nil {
			return nil, err
		}
		payload := candidatePayload(dishes, stations)
		candidates := append(payload["dishes"].([]map[string]interface{}), payload["stations"].([]map[string]interface{})...)
		picks, lerr := ai.Rank(ctx, ai.Input{Question: q, Candidates: candidates, Quotes: quotes}, func(callCtx context.Context, messages []router.Message) (string, error) {
			return s.chain.Run(callCtx, targets, messages, time.Duration(s.cfg.AI.TimeoutMS)*time.Millisecond)
		})
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if lerr != nil {
			degraded = true
			degradedReason = ExplainLLMError(lerr.Error())
			if errors.Is(lerr, guardrails.ErrSelection) {
				degradedReason = "模型结果未通过候选校验，已使用平台规则推荐"
			}
			answer = ruleAnswer(dishes, stations, conds)
		} else {
			var chosenDishes, chosenStations []store.Row
			for _, index := range picks {
				if index < len(dishes) {
					chosenDishes = append(chosenDishes, dishes[index])
				} else {
					chosenStations = append(chosenStations, stations[index-len(dishes)])
				}
			}
			dishes, stations = chosenDishes, chosenStations
			answer = ruleAnswer(dishes, stations, conds)
		}
	} else {
		degraded = true
		degradedReason = "尚未配置可用的模型（请到「模型设置」添加并测试连接）"
		if hasProvider {
			degradedReason = "暂无符合条件的数据，请调整筛选条件"
		}
		answer = ruleAnswer(dishes, stations, conds)
	}

	if obs.Locate && len(dishes) > 0 {
		if loc := ai.Location(ctx, registry, dishes[0]); loc != "" {
			answer = truncateRunes(loc+"\n"+answer, 250)
		}
	}
	recommendations := make([]map[string]interface{}, 0)
	for i, d := range dishes {
		if i >= 4 {
			break
		}
		recommendations = append(recommendations, map[string]interface{}{
			"subjectType": 0, "subjectId": d["id"], "name": d["name"], "canteenId": d["canteen_id"],
			"reason": fmt.Sprintf("%s（%s）· 约 %v 元 · 平台评分 %v",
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

	// 保存本轮会话，沿用已有历史接口
	condsJSON, _ := json.Marshal(conds)
	recsJSON, _ := json.Marshal(recommendations)
	_, _ = s.db.ExecContext(ctx,
		"INSERT INTO ai_conversation (user_id, question, parsed_conditions, recommend_ids, answer) VALUES (?, ?, ?, ?, ?)",
		userID, q, string(condsJSON), string(recsJSON), answer)

	slog.Info("ai.ask", "trace_id", traceID, "prompt_version", ai.PromptVersion, "tools", registry.Calls(), "candidates", len(recommendations), "duration_ms", time.Since(started).Milliseconds(), "degraded", degraded, "reason", degradedReason)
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
