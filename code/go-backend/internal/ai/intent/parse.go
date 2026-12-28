// Package intent parses bounded offline dining constraints.
package intent

import (
	"fmt"
	"regexp"
	"strings"
)

var tabooPatterns = []struct {
	re  *regexp.Regexp
	tag string
}{
	{regexp.MustCompile(`素食|吃素|不要肉|不吃肉|纯素`), "素食"},
	{regexp.MustCompile(`清真`), "清真"},
	{regexp.MustCompile(`(?:不吃|不要|不加|别放|不放|去掉|无|忌|讨厌|过敏|不能吃|不喜欢|不想吃)(?:放|加)?香菜|香菜(?:过敏|不要|不行|也不行)`), "无香菜"},
	{regexp.MustCompile(`(?:不吃|不要|不加|别放|不放|去掉|无|忌)(?:葱蒜|葱|蒜)|(?:葱蒜|葱|蒜)(?:过敏|不要|不行|也不行)`), "无葱蒜"},
}

var categoryHints = []string{
	"麻辣烫", "麻辣香锅", "麻辣拌", "沙县", "兰州拉面", "黄焖鸡", "奶茶", "果茶", "水果茶",
	"咖啡", "汉堡", "披萨", "炸鸡", "饺子", "包子", "馄饨", "扁肉", "粥", "米线",
	"米粉", "河粉", "肠粉", "酸辣粉", "螺蛳粉", "土豆粉", "烤肉", "烧烤", "火锅", "冒菜",
	"串串", "关东煮", "寿司", "日式", "日料", "韩式", "韩餐", "湘菜", "川菜", "粤菜",
	"东北菜", "陕西菜", "闽菜", "家常菜", "快餐", "简餐", "铁板", "水果", "轻食", "沙拉",
	"炒饭", "盖浇饭", "自选餐", "自选菜", "甜点", "甜品", "蛋糕", "面包", "烧腊", "小吃",
	"面食", "面点", "米饭套餐", "粉面", "面",
}

// 同义说法 → 平台检索关键词（如「日料」对应库内档口品类「日式」）
var categoryAliases = []struct {
	re *regexp.Regexp
	kw string
}{
	{regexp.MustCompile(`日料|日式料理`), "日式"},
	{regexp.MustCompile(`韩料|韩餐|韩国菜`), "韩式"},
}

// 口味词 → dish.taste_tags 词表（组内 OR、组间 AND；麻/辣单独处理见 ParseConditions）
var tasteGroups = []struct {
	re   *regexp.Regexp
	tags []string
}{
	{regexp.MustCompile(`清淡|少油|不油|清爽`), []string{"清淡", "少油"}},
	{regexp.MustCompile(`酸甜|糖醋`), []string{"酸甜"}},
	{regexp.MustCompile(`咸鲜|鲜香`), []string{"咸鲜"}},
	{regexp.MustCompile(`爽口|开胃`), []string{"爽口"}},
	{regexp.MustCompile(`浓郁|重口`), []string{"浓郁"}},
}

// 非口味语境里含「麻」的常见词：先剔除再扫口味词（避免「麻烦推荐一下」「麻酱」被当成要吃麻辣）
var tasteNoise = regexp.MustCompile(`麻烦|麻酱|麻薯|麻花|芝麻|麻油|麻将|麻婆豆腐|麻豆|麻疹`)

var (
	budget         = regexp.MustCompile(`(?:只有|预算|最多|不超过|不高于|不多于|不超|上限|不贵于)\s*(\d+(?:\.\d+)?)\s*(?:块钱?|元)?`)
	mild           = regexp.MustCompile(`(?:不想吃|不吃|不要|不能吃|不喜欢|不|少|免)(?:太|很|吃)?辣`)
	rating         = regexp.MustCompile(`评分\s*([0-5](?:\.\d+)?)\s*分?|(?:至少\s*)?([0-5](?:\.\d+)?)分以上`)
	rePriceRange   = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*[-到至]\s*(\d+(?:\.\d+)?)\s*(?:元|块钱?)`)
	rePriceMax     = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*(?:元|块钱?)\s*(?:以内|以下|之内)`)
	rePriceMin     = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*(?:元|块钱?)\s*(?:以上|往上)`)
	reDeliveryWant = regexp.MustCompile(`外卖|配送|送餐|跑腿|代取`)
	reHighRating   = regexp.MustCompile(`好吃|推荐|高分|口碑|最好|评分高`)
	reCheap        = regexp.MustCompile(`便宜|实惠|性价比|省钱|不贵`)
)

// AIConditions 解析出的检索条件
type AIConditions struct {
	Allowed     []int `json:"-"`
	DishID      int   `json:"dishId,omitempty"`
	CheaperThan int   `json:"cheaperThan,omitempty"`
	Exclude     int   `json:"exclude,omitempty"`

	PriceMin       *float64   `json:"priceMin"`
	PriceMax       *float64   `json:"priceMax"`
	Taboo          []string   `json:"taboo"`
	Keyword        string     `json:"keyword"`
	Mild           bool       `json:"mild,omitempty"`
	RatingMin      float64    `json:"ratingMin,omitempty"`
	WantDelivery   bool       `json:"wantDelivery"`
	WantHighRating bool       `json:"wantHighRating"`
	Taste          [][]string `json:"taste,omitempty"`
	ExcludeIDs     []int      `json:"excludeIds,omitempty"`
}

func ParseConditions(question string) AIConditions {
	q := question
	if r := []rune(q); len(r) > 500 {
		q = string(r[:500])
	}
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
	if m := budget.FindStringSubmatch(q); m != nil && conds.PriceMax == nil {
		v := mustFloat(m[1])
		conds.PriceMax = &v
	}
	conds.Mild = mild.MatchString(q)
	if m := rating.FindStringSubmatch(q); m != nil {
		conds.RatingMin = mustFloat(m[1] + m[2])
	}
	if reCheap.MatchString(q) && conds.PriceMin == nil && conds.PriceMax == nil {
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
	// 品类关键词：同义说法优先，其次扩展词表
	for _, a := range categoryAliases {
		if a.re.MatchString(q) {
			conds.Keyword = a.kw
			break
		}
	}
	if conds.Keyword == "" {
		for _, c := range categoryHints {
			if strings.Contains(q, c) {
				conds.Keyword = c
				break
			}
		}
	}
	// 口味：先剔除命中的品类词与「麻烦/麻酱」等干扰词，再扫口味词
	tasteText := q
	if conds.Keyword != "" {
		tasteText = strings.ReplaceAll(tasteText, conds.Keyword, "")
	}
	tasteText = tasteNoise.ReplaceAllString(tasteText, "")
	if !conds.Mild {
		// 「麻辣」= 辣或麻任一命中即可；单独「麻」只认 微麻，单独「辣」认 偏辣/香辣
		if strings.Contains(tasteText, "麻辣") {
			conds.Taste = append(conds.Taste, []string{"偏辣", "香辣", "微麻"})
		} else {
			if strings.Contains(tasteText, "麻") {
				conds.Taste = append(conds.Taste, []string{"微麻"})
			}
			if strings.Contains(tasteText, "辣") {
				conds.Taste = append(conds.Taste, []string{"偏辣", "香辣"})
			}
		}
	}
	for _, g := range tasteGroups {
		if g.re.MatchString(tasteText) {
			conds.Taste = append(conds.Taste, g.tags)
		}
	}
	return conds
}

func mustFloat(s string) float64 {
	var f float64
	_, _ = fmt.Sscanf(s, "%g", &f)
	return f
}
