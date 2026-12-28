// Package memory resolves follow-ups against the authenticated user's own turn.
package memory

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"github.com/dafu-shike/go-backend/internal/ai/intent"
	"github.com/dafu-shike/go-backend/internal/ai/retrieval"
)

var follow = regexp.MustCompile(`那它|它多少钱|第[一二三四1234]个|再便宜|便宜一点|更便宜|换一个|换一家|还有别的|还有其他的?|换一批|换一些|再来几?个?|还有吗|别的呢|其他的呢|换换|换点别的|来点别的|不要这些|有没有别的`)

// batchFollow 表示「换一批」类追问：沿用上一轮条件并排除上一轮推荐过的全部菜品
var batchFollow = regexp.MustCompile(`还有别的|还有其他的?|换一批|换一些|再来几?个?|还有吗|别的呢|其他的呢|换换|换点别的|来点别的|不要这些|有没有别的`)

type Card struct{ SubjectID, SubjectType int }

func Resolve(ctx context.Context, db retrieval.Reader, uid int64, previous, q string, c intent.AIConditions) (intent.AIConditions, bool, error) {
	if previous == "" || !follow.MatchString(q) || uid <= 0 {
		return c, false, nil
	}
	if len([]rune(previous)) > 500 {
		return c, true, nil
	}
	rows, err := db.RowsContext(ctx, "SELECT parsed_conditions,recommend_ids FROM ai_conversation WHERE user_id=? AND question=? AND created_at>=NOW()-INTERVAL 1 DAY ORDER BY id DESC LIMIT 1", uid, previous)
	if err != nil || len(rows) == 0 {
		return c, true, err
	}
	var prior intent.AIConditions
	var cards []Card
	raw, _ := rows[0]["parsed_conditions"].(string)
	refs, _ := rows[0]["recommend_ids"].(string)
	if json.Unmarshal([]byte(raw), &prior) != nil || json.Unmarshal([]byte(refs), &cards) != nil {
		return c, true, nil
	}
	if batchFollow.MatchString(q) {
		// 换一批：沿用上一轮条件，排除上一轮推荐过的全部菜品（候选耗尽时由调用方兜底提示）
		for _, card := range cards {
			if card.SubjectType == 0 && card.SubjectID > 0 && !slices.Contains(prior.ExcludeIDs, card.SubjectID) {
				prior.ExcludeIDs = append(prior.ExcludeIDs, card.SubjectID)
			}
		}
		if len(c.Taste) > 0 {
			prior.Taste = c.Taste
		}
		if c.Keyword != "" {
			prior.Keyword = c.Keyword
		}
		if c.Mild {
			prior.Mild = true
		}
		prior.DishID, prior.CheaperThan, prior.Exclude = 0, 0, 0
		return prior, false, nil
	}
	index := 0
	for i, label := range []string{"一", "二", "三", "四"} {
		if strings.Contains(q, "第"+label+"个") || strings.Contains(q, "第"+string(rune('1'+i))+"个") {
			index = i
		}
	}
	if index >= len(cards) || cards[index].SubjectType != 0 || cards[index].SubjectID < 1 {
		return c, true, nil
	}
	if prior.Taboo == nil {
		prior.Taboo = []string{}
	}
	for _, tag := range c.Taboo {
		if !slices.Contains(prior.Taboo, tag) {
			prior.Taboo = append(prior.Taboo, tag)
		}
	}
	if c.PriceMax != nil && !strings.Contains(q, "便宜") {
		prior.PriceMax = c.PriceMax
	}
	if c.PriceMin != nil {
		prior.PriceMin = c.PriceMin
	}
	prior.Mild = prior.Mild || c.Mild
	if c.Keyword != "" {
		prior.Keyword = c.Keyword
	}
	if len(c.Taste) > 0 {
		prior.Taste = c.Taste
	}
	if c.RatingMin > 0 {
		prior.RatingMin = c.RatingMin
	}
	prior.DishID, prior.CheaperThan, prior.Exclude, prior.ExcludeIDs = 0, 0, 0, nil
	id := cards[index].SubjectID
	if strings.Contains(q, "便宜") {
		prior.CheaperThan = id
	} else if strings.Contains(q, "换一") {
		prior.Exclude = id
	} else {
		prior.DishID = id
	}
	return prior, false, nil
}
