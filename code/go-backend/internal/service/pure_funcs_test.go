package service

import (
	"math"
	"strings"
	"testing"
	"time"
)

func f64(v float64) *float64 { return &v }

func TestParseConditionsPriceRange(t *testing.T) {
	c := ParseConditions("推荐一个 10 到 20 元的麻辣烫")
	if c.PriceMin == nil || c.PriceMax == nil || *c.PriceMin != 10 || *c.PriceMax != 20 {
		t.Fatalf("价格区间解析异常: min=%v max=%v", c.PriceMin, c.PriceMax)
	}
	if c.Keyword != "麻辣烫" {
		t.Fatalf("品类关键词=%q want 麻辣烫", c.Keyword)
	}
	c = ParseConditions("5-8元有什么")
	if c.PriceMin == nil || c.PriceMax == nil || *c.PriceMin != 5 || *c.PriceMax != 8 {
		t.Fatalf("连字符区间解析异常: %+v", c)
	}
	c = ParseConditions("6至9元")
	if c.PriceMin == nil || c.PriceMax == nil || *c.PriceMin != 6 || *c.PriceMax != 9 {
		t.Fatalf("「至」区间解析异常: %+v", c)
	}
}

func TestParseConditionsPriceMaxAndMin(t *testing.T) {
	c := ParseConditions("10 元以内有什么")
	if c.PriceMax == nil || *c.PriceMax != 10 || c.PriceMin != nil {
		t.Fatalf("上限解析异常: %+v", c)
	}
	c = ParseConditions("15元以上")
	if c.PriceMin == nil || *c.PriceMin != 15 || c.PriceMax != nil {
		t.Fatalf("下限解析异常: %+v", c)
	}
}

func TestParseConditionsCheapDefaultMax(t *testing.T) {
	c := ParseConditions("有什么便宜又好吃的")
	if c.PriceMax == nil || *c.PriceMax != 12 {
		t.Fatalf("「便宜」应默认上限 12 元: %v", c.PriceMax)
	}
	if !c.WantHighRating {
		t.Fatal("「好吃」应置 WantHighRating")
	}
}

func TestParseConditionsTaboo(t *testing.T) {
	c := ParseConditions("不要香菜的素食，还有葱蒜也不行")
	want := map[string]bool{"素食": true, "无香菜": true, "无葱蒜": true}
	if len(c.Taboo) != 3 {
		t.Fatalf("忌口应命中 3 项: %v", c.Taboo)
	}
	for _, tg := range c.Taboo {
		if !want[tg] {
			t.Fatalf("意外的忌口标签 %q", tg)
		}
	}
	c = ParseConditions("要清真的")
	if len(c.Taboo) != 1 || c.Taboo[0] != "清真" {
		t.Fatalf("清真忌口解析异常: %v", c.Taboo)
	}
}

func TestParseConditionsDeliveryAndCategory(t *testing.T) {
	c := ParseConditions("想点外卖的汉堡")
	if !c.WantDelivery {
		t.Fatal("「外卖」应置 WantDelivery")
	}
	if c.Keyword != "汉堡" {
		t.Fatalf("Keyword=%q want 汉堡", c.Keyword)
	}
	c = ParseConditions("随便吃点")
	if c.WantDelivery || c.WantHighRating || c.PriceMax != nil || c.Keyword != "" || len(c.Taboo) != 0 {
		t.Fatalf("无条件问题不应误判: %+v", c)
	}
}

func TestParseConditionsTruncatesLongQuestion(t *testing.T) {
	long := strings.Repeat("啊", 800) + "10元以内"
	c := ParseConditions(long)
	if c.PriceMax != nil {
		t.Fatal("超过 500 字的部分应被截断，不应解析到后面的价格条件")
	}
}

func TestRuleAnswerWithDishes(t *testing.T) {
	dishes := []storeRow{
		{"name": "招牌麻辣烫", "station_name": "一食堂A窗口", "canteen_name": "一食堂", "price": 12.0, "rating_avg": 4.6, "review_count": 23},
		{"name": "番茄米线", "station_name": "一食堂B窗口", "canteen_name": "一食堂", "price": 10.0, "rating_avg": 4.4, "review_count": 15},
		{"name": "酸辣粉", "station_name": "二食堂", "canteen_name": "二食堂", "price": 8.0, "rating_avg": 4.2, "review_count": 9},
		{"name": "第四道不应出现", "station_name": "x", "canteen_name": "y", "price": 5.0, "rating_avg": 4.0, "review_count": 1},
	}
	conds := AIConditions{PriceMax: f64(15), Taboo: []string{"无香菜"}}
	got := ruleAnswer(dishes, nil, conds)
	if !strings.Contains(got, "根据平台真实评价数据") {
		t.Fatalf("缺少引导语: %q", got)
	}
	for _, want := range []string{"1. 招牌麻辣烫", "2. 番茄米线", "3. 酸辣粉"} {
		if !strings.Contains(got, want) {
			t.Fatalf("缺少推荐项 %q: %s", want, got)
		}
	}
	if strings.Contains(got, "第四道不应出现") {
		t.Fatalf("最多只应列 3 道: %s", got)
	}
	if !strings.Contains(got, "已为你避开：无香菜") || !strings.Contains(got, "0-15") {
		t.Fatalf("缺少忌口/价格说明: %s", got)
	}
}

func TestRuleAnswerStationsFallback(t *testing.T) {
	stations := []storeRow{{"name": "老王麻辣烫", "canteen_name": "学生街", "rating_avg": 4.8, "review_count": 40}}
	got := ruleAnswer(nil, stations, AIConditions{})
	if !strings.Contains(got, "1. 老王麻辣烫") || !strings.Contains(got, "学生街") {
		t.Fatalf("档口兜底文案异常: %s", got)
	}
}

func TestRuleAnswerEmpty(t *testing.T) {
	got := ruleAnswer(nil, nil, AIConditions{})
	if !strings.Contains(got, "暂时没找到完全匹配的点位") {
		t.Fatalf("空结果应给出降级提示: %q", got)
	}
}

func TestMaskKey(t *testing.T) {
	cases := []struct {
		in, want string
	}{
		{"sk-test-1234567890abcdef", "sk-t****cdef"},
		{"12345678", "****"},
		{"123456789", "1234****6789"},
		{"", ""},
	}
	for _, c := range cases {
		if got := maskKey(c.in); got != c.want {
			t.Fatalf("maskKey(%q)=%q want %q", c.in, got, c.want)
		}
	}
}

func TestNormalizeProtocol(t *testing.T) {
	if normalizeProtocol("anthropic", nil) != "anthropic" {
		t.Fatal("合法协议应原样返回")
	}
	if normalizeProtocol("", nil) != "openai" {
		t.Fatal("无历史行时非法协议回落 openai")
	}
	if normalizeProtocol("garbage", storeRow{"protocol": "anthropic"}) != "anthropic" {
		t.Fatal("有历史行时非法协议回落历史协议")
	}
	if normalizeProtocol("openai", storeRow{"protocol": "anthropic"}) != "openai" {
		t.Fatal("合法协议不应被历史值覆盖")
	}
}

func TestTypeText(t *testing.T) {
	cases := map[interface{}]string{float64(0): "校内食堂", 0: "校内食堂", float64(4): "外卖", "4": "外卖", float64(1): "周边点位", float64(2): "周边点位", float64(3): "周边点位"}
	for in, want := range cases {
		if got := typeText(in); got != want {
			t.Fatalf("typeText(%v)=%q want %q", in, got, want)
		}
	}
}

func TestCandidatePayload(t *testing.T) {
	dishes := []storeRow{{"name": "麻辣烫", "station_name": "A窗口", "canteen_name": "一食堂", "type": 0, "price": 12.5, "taste_tags": "偏辣", "taboo_tags": "", "rating_avg": 4.5, "review_count": 3}}
	stations := []storeRow{{"name": "A窗口", "canteen_name": "一食堂", "category": "麻辣烫", "rating_avg": 4.5, "review_count": 3}}
	out := candidatePayload(dishes, stations)
	dl := out["dishes"].([]map[string]interface{})
	if len(dl) != 1 || dl[0]["菜品"] != "麻辣烫" || dl[0]["点位类型"] != "校内食堂" || dl[0]["平台评分"].(float64) != 4.5 {
		t.Fatalf("菜品候选载荷异常: %#v", dl)
	}
	sl := out["stations"].([]map[string]interface{})
	if len(sl) != 1 || sl[0]["档口"] != "A窗口" || sl[0]["品类"] != "麻辣烫" {
		t.Fatalf("档口候选载荷异常: %#v", sl)
	}
}

func TestLevelOf(t *testing.T) {
	cases := map[int]int{0: 1, 49: 1, 50: 2, 99: 2, 100: 3, 950: 20, 5000: 20}
	for exp, want := range cases {
		if got := levelOf(exp); got != want {
			t.Fatalf("levelOf(%d)=%d want %d", exp, got, want)
		}
	}
}

func TestMoodOf(t *testing.T) {
	// parseTimeStrict 用 time.Parse 按 UTC 解析 "YYYY-MM-DD HH:MM:SS"，测试输入统一按 UTC 生成
	now := time.Now()
	recent := now.UTC().Add(-2 * time.Hour).Format("2006-01-02 15:04:05")
	mid := now.UTC().Add(-18 * time.Hour).Format("2006-01-02 15:04:05")
	old := now.UTC().Add(-30 * time.Hour).Format("2006-01-02 15:04:05")

	if mood, never := moodOf(recent, nil); mood != "happy" || never {
		t.Fatalf("2 小时前喂过应 happy 且 fedNever=false，实际 %s/%v", mood, never)
	}
	if mood, never := moodOf(mid, nil); mood != "normal" || never {
		t.Fatalf("18 小时前喂过应 normal，实际 %s/%v", mood, never)
	}
	if mood, never := moodOf(old, nil); mood != "hungry" || never {
		t.Fatalf("30 小时前喂过应 hungry，实际 %s/%v", mood, never)
	}
	if mood, never := moodOf(nil, now.UTC().Add(-3*time.Hour).Format("2006-01-02 15:04:05")); mood != "normal" || !never {
		t.Fatalf("从未投喂且 3 小时内注册应 normal+never，实际 %s/%v", mood, never)
	}
	if mood, never := moodOf(nil, now.UTC().Add(-30*time.Hour).Format("2006-01-02 15:04:05")); mood != "hungry" || !never {
		t.Fatalf("从未投喂且注册超 24 小时应 hungry+never，实际 %s/%v", mood, never)
	}
}

func TestRewardOf(t *testing.T) {
	for day := 1; day <= 6; day++ {
		if got := rewardOf(day); got != 10 {
			t.Fatalf("第 %d 天应 10 金币，实际 %d", day, got)
		}
	}
	if got := rewardOf(7); got != 50 {
		t.Fatalf("第 7 天应 50 金币，实际 %d", got)
	}
}

func TestJSONNumber(t *testing.T) {
	cases := []struct {
		in   string
		want float64
	}{
		{"", 0}, {"123", 123}, {"-45.5", -45.5}, {"3.14abc", 3.14}, {"abc", 0}, {"0.25", 0.25}, {"-0.5", -0.5},
	}
	for _, c := range cases {
		var f float64
		jsonNumber(c.in, &f)
		if math.Abs(f-c.want) > 1e-9 {
			t.Fatalf("jsonNumber(%q)=%v want %v", c.in, f, c.want)
		}
	}
}

func TestContainsStrAndTrimList(t *testing.T) {
	if !containsStr([]string{"a", "b"}, "b") || containsStr([]string{"a"}, "c") {
		t.Fatal("containsStr 异常")
	}
	if got := trimList([]string{" 1 ", "2", "3"}, 2); len(got) != 2 || got[0] != "1" || got[1] != "2" {
		t.Fatalf("trimList 应去空白并截断: %v", got)
	}
}

func TestClampAndClampDefault(t *testing.T) {
	if clamp(5, 0, 10) != 5 || clamp(-1, 0, 10) != 0 || clamp(11, 0, 10) != 10 || clamp(math.NaN(), 3, 10) != 3 {
		t.Fatal("clamp 异常")
	}
	// JS 的 Number(x) || 默认值：0 也按缺省处理
	if clampDefault(0, 24, 12, 72) != 24 || clampDefault(5, 24, 12, 72) != 12 || clampDefault(30, 24, 12, 72) != 30 || clampDefault(100, 24, 12, 72) != 72 {
		t.Fatal("clampDefault 异常")
	}
}

func TestSafeDate(t *testing.T) {
	cases := []struct {
		in   interface{}
		want string // 空串表示期望 todayStr()
	}{
		{"2026-12-10", "2026-12-10"},
		{"2026-02-29", ""}, // 非闰年非法日期
		{"2024-02-29", "2024-02-29"},
		{"2026-1-1", ""},
		{"not-a-date", ""},
		{"2026-12-10T10:00:00", "2026-12-10"},
		{nil, ""},
	}
	for _, c := range cases {
		got := safeDate(c.in)
		if c.want == "" {
			if got != todayStr() {
				t.Fatalf("safeDate(%v)=%q want today %q", c.in, got, todayStr())
			}
		} else if got != c.want {
			t.Fatalf("safeDate(%v)=%q want %q", c.in, got, c.want)
		}
	}
}

func TestSafeLayoutSanitizes(t *testing.T) {
	raw := []interface{}{
		map[string]interface{}{"kind": "text", "text": "好吃", "x": 9999, "y": -9999, "w": 0, "rot": 500, "z": 0, "color": "zzz", "size": 999},
		map[string]interface{}{"kind": "sticker", "sticker": 3, "src": strings.Repeat("a", 400), "x": 100, "y": 200, "w": 150, "rot": 0, "z": 5, "size": 30},
		"not-an-object",
	}
	out := safeLayout(raw)
	if len(out) != 2 {
		t.Fatalf("应跳过非对象项: %d", len(out))
	}
	t0 := out[0]
	if t0["kind"] != "text" || t0["x"].(float64) != 750 || t0["y"].(float64) != -100 || t0["w"].(float64) != 120 || t0["rot"].(float64) != 180 || t0["z"].(float64) != 1 || t0["color"] != "3a2e1a" || t0["size"].(float64) != 72 {
		t.Fatalf("文本项归一异常: %#v", t0)
	}
	t1 := out[1]
	if t1["kind"] != "sticker" || t1["src"].(string) != strings.Repeat("a", 300) || t1["x"].(float64) != 100 || t1["w"].(float64) != 150 || t1["z"].(float64) != 5 || t1["size"].(float64) != 30 {
		t.Fatalf("贴纸项归一异常: %#v", t1)
	}
	if l := safeLayout("not json"); len(l) != 0 {
		t.Fatalf("非法输入应返回空切片: %v", l)
	}
	if l := safeLayout(nil); len(l) != 0 {
		t.Fatalf("nil 应返回空切片: %v", l)
	}
}

func TestSafeLayoutCapsAt60(t *testing.T) {
	arr := make([]interface{}, 80)
	for i := range arr {
		arr[i] = map[string]interface{}{"kind": "text", "text": "x"}
	}
	if got := len(safeLayout(arr)); got != 60 {
		t.Fatalf("最多 60 项，实际 %d", got)
	}
}

func TestNormalizeDimensionConfig(t *testing.T) {
	name, types, weight, sortN, err := normalizeDimensionConfig(map[string]interface{}{
		"name": " 香气 ", "applicableTypes": []interface{}{float64(0), float64(2), float64(0), float64(9), float64(2)}, "weight": 1.5, "sort": 3,
	})
	if err != nil {
		t.Fatalf("合法配置不应报错: %v", err)
	}
	if name != "香气" || len(types) != 2 || types[0] != 0 || types[1] != 2 || weight != 1.5 || sortN != 3 {
		t.Fatalf("归一结果异常: %q %v %v %d", name, types, weight, sortN)
	}
	bad := []map[string]interface{}{
		{"name": "", "applicableTypes": []interface{}{0.0}, "weight": 1, "sort": 1},
		{"name": strings.Repeat("长", 21), "applicableTypes": []interface{}{0.0}, "weight": 1, "sort": 1},
		{"name": "x", "applicableTypes": []interface{}{9.0}, "weight": 1, "sort": 1},
		{"name": "x", "applicableTypes": []interface{}{0.0}, "weight": 0, "sort": 1},
		{"name": "x", "applicableTypes": []interface{}{0.0}, "weight": 11, "sort": 1},
		{"name": "x", "applicableTypes": []interface{}{0.0}, "weight": 1, "sort": 1.5},
		{"name": "x", "applicableTypes": []interface{}{0.0}, "weight": 1, "sort": 1000},
	}
	for i, in := range bad {
		if _, _, _, _, err := normalizeDimensionConfig(in); err == nil {
			t.Fatalf("非法配置 #%d 应报错", i)
		}
	}
}

func TestNormalizeGroupInput(t *testing.T) {
	key, label, sortN, enabled, err := normalizeGroupInput(map[string]interface{}{"groupKey": " New_Group ", "label": " 新分组 ", "sort": 2, "enabled": false})
	if err != nil || key != "new_group" || label != "新分组" || sortN != 2 || enabled {
		t.Fatalf("归一异常: %q %q %d %v %v", key, label, sortN, enabled, err)
	}
	for _, in := range []map[string]interface{}{
		{"groupKey": "1bad", "label": "x", "sort": 1},
		{"groupKey": "ok", "label": "", "sort": 1},
		{"groupKey": "ok", "label": strings.Repeat("字", 13), "sort": 1},
		{"groupKey": "ok", "label": "x", "sort": -1},
	} {
		if _, _, _, _, err := normalizeGroupInput(in); err == nil {
			t.Fatalf("非法输入应报错: %v", in)
		}
	}
}

func TestNormalizePresetInput(t *testing.T) {
	kind, label, lo, hi, sortN, enabled, err := normalizePresetInput(map[string]interface{}{"kind": "price", "label": "10元内", "lo": 0, "hi": 10, "sort": 1})
	if err != nil || kind != "price" || label != "10元内" || lo.(float64) != 0 || hi.(float64) != 10 || sortN != 1 || !enabled {
		t.Fatalf("合法档位归一异常: %v %v %v %v %d %v %v", kind, label, lo, hi, sortN, enabled, err)
	}
	if _, _, lo, hi, _, _, err := normalizePresetInput(map[string]interface{}{"kind": "price", "label": "50以上", "lo": 50, "hi": "", "sort": 2}); err != nil || lo.(float64) != 50 || hi != nil {
		t.Fatalf("空上限应归一为 nil: %v %v %v", lo, hi, err)
	}
	bad := []map[string]interface{}{
		{"kind": "other", "label": "x", "lo": 1, "hi": 2, "sort": 1},
		{"kind": "price", "label": "", "lo": 1, "hi": 2, "sort": 1},
		{"kind": "price", "label": "x", "lo": 20, "hi": 10, "sort": 1},
		{"kind": "rating", "label": "x", "lo": nil, "hi": 5, "sort": 1},
		{"kind": "rating", "label": "x", "lo": 6, "hi": 5, "sort": 1},
		{"kind": "price", "label": "x", "lo": "abc", "hi": 10, "sort": 1},
		{"kind": "price", "label": "x", "lo": 1, "hi": 10000, "sort": 1},
		{"kind": "price", "label": "x", "lo": 1, "hi": 2, "sort": 1.2},
	}
	for i, in := range bad {
		if _, _, _, _, _, _, err := normalizePresetInput(in); err == nil {
			t.Fatalf("非法档位 #%d 应报错", i)
		}
	}
}

func TestPresetBound(t *testing.T) {
	if v, ok := presetBound(nil); v != nil || !ok {
		t.Fatal("nil 应归一为 (nil,true)")
	}
	if v, ok := presetBound("  "); v != nil || !ok {
		t.Fatal("空白串应归一为 (nil,true)")
	}
	if v, ok := presetBound("12.5"); !ok || v.(float64) != 12.5 {
		t.Fatalf("数字串解析异常: %v %v", v, ok)
	}
	if _, ok := presetBound("abc"); ok {
		t.Fatal("非法数字应返回 ok=false")
	}
	if _, ok := presetBound(math.Inf(1)); ok {
		t.Fatal("Inf 应返回 ok=false")
	}
}

func TestBoolish(t *testing.T) {
	cases := []struct {
		in   interface{}
		val  bool
		want bool
	}{
		{true, true, true}, {false, false, true}, {float64(0), false, true}, {float64(1), true, true},
		{int(0), false, true}, {int(1), true, true}, {int64(1), true, true},
		{float64(2), false, false}, {"1", false, false}, {nil, false, false},
	}
	for _, c := range cases {
		v, ok := boolish(c.in)
		if ok != c.want || (ok && v != c.val) {
			t.Fatalf("boolish(%#v)=(%v,%v) want (%v,%v)", c.in, v, ok, c.val, c.want)
		}
	}
}

func TestHotScore(t *testing.T) {
	now := time.Now()
	fresh := now.Add(-1 * time.Hour).Format("2006-01-02 15:04:05")
	old := now.Add(-30 * 24 * time.Hour).Format("2006-01-02 15:04:05")
	// 互动权重：likes*3 + comments*2；新鲜度最多 +3
	if got := hotScore(0, 0, old); got != 0 {
		t.Fatalf("过期无互动应为 0，实际 %v", got)
	}
	if got := hotScore(0, 0, fresh); got < 2.9 || got > 3 {
		t.Fatalf("新鲜无互动应接近 3，实际 %v", got)
	}
	if got := hotScore(5, 2, old); got != 19 {
		t.Fatalf("5 赞 2 评过期应为 19，实际 %v", got)
	}
	if got := hotScore(5, 2, fresh); got < 21.9 || got > 22.1 {
		t.Fatalf("5 赞 2 评新鲜应约 22，实际 %v", got)
	}
	if got := hotScore(1, 0, "not-a-time"); got != 3 {
		t.Fatalf("时间非法时新鲜度为 0，实际 %v", got)
	}
}

func TestParseTime(t *testing.T) {
	for _, in := range []interface{}{"2026-12-10T08:00:00Z", "2026-12-10T08:00:00.000Z", "2026-12-10 08:00:00"} {
		if pt := parseTime(in); pt.IsZero() {
			t.Fatalf("parseTime(%v) 不应为零值", in)
		}
	}
	if !parseTime("bad").IsZero() || !parseTime(nil).IsZero() {
		t.Fatal("非法输入应返回零值时间")
	}
}

func TestImageURL(t *testing.T) {
	cases := map[interface{}]string{
		"cover/202610/a.jpg": "/img/cover/202610/a.jpg",
		"/img/already.jpg":   "/img/already.jpg",
		"http://x/y.jpg":     "http://x/y.jpg",
		"blob:http://x/1":    "blob:http://x/1",
		"":                   "/img/",
		"preset:foo":         "/img/preset:foo",
	}
	for in, want := range cases {
		if got := imageURL(in); got != want {
			t.Fatalf("imageURL(%v)=%q want %q", in, got, want)
		}
	}
}

func TestRefIDAndToNum(t *testing.T) {
	// 与 Node 的 parseInt(id.replace(/^[a-z]+/, '')) 同口径：去掉字母前缀后按整数解析（"p-12" → -12 属同源行为）
	cases := map[interface{}]int64{"p12": 12, "r34": 34, "p-12": -12, "123": 123, "abc": 0, nil: 0, float64(5): 5, "p-0": 0}
	for in, want := range cases {
		if got := refID(in); got != want {
			t.Fatalf("refID(%v)=%d want %d", in, got, want)
		}
	}
	if toNum("3.5") != 3.5 || toNum(nil) != 0 || toNum("x") != 0 {
		t.Fatal("toNum 异常")
	}
}

func TestRefsOf(t *testing.T) {
	links := []interface{}{
		map[string]interface{}{"kind": "canteen", "id": float64(3), "name": "一食堂"},
		map[string]interface{}{"kind": "station", "id": float64(4), "name": "A窗口"},
		map[string]interface{}{"kind": "dish", "id": float64(5), "name": "麻辣烫"},
		map[string]interface{}{"kind": "review", "id": float64(6), "name": "点评"},
		map[string]interface{}{"kind": "checkin", "id": float64(7), "name": "打卡"},
		map[string]interface{}{"kind": "journal", "id": float64(8), "name": "手账"},
		map[string]interface{}{"kind": "dish", "id": float64(0), "name": "无效"},
		"garbage",
	}
	out := refsOf(links)
	if len(out) != 5 {
		t.Fatalf("应输出 5 条有效引用，实际 %d: %#v", len(out), out)
	}
	wantURL := map[string]string{"canteen": "/canteen/3", "station": "/station/4", "dish": "/dish/5", "review": "/post/6", "checkin": "/checkin/7"}
	for _, r := range out {
		if wantURL[r["kind"].(string)] != r["url"].(string) {
			t.Fatalf("引用 %v url=%v want %v", r["kind"], r["url"], wantURL[r["kind"].(string)])
		}
	}
	if out := refsOf(nil); len(out) != 0 {
		t.Fatal("nil 应返回空切片")
	}
}

func TestMediaOfPrefersMediaAndMergesLegacyJournals(t *testing.T) {
	r := storeRow{
		"media":  `[{"kind":"image","key":"a.jpg"}]`,
		"images": `["ignored.jpg"]`,
		"links":  `[{"kind":"journal","id":9,"name":"周末手账","journal":{"title":"t"}}]`,
	}
	out := mediaOf(r)
	if len(out) != 2 {
		t.Fatalf("应为 手账 + 图片 共 2 项，实际 %d: %#v", len(out), out)
	}
	if out[0].(map[string]interface{})["kind"] != "journal" || out[1].(map[string]interface{})["key"] != "a.jpg" {
		t.Fatalf("顺序/内容异常: %#v", out)
	}
	// 无 media 时回退 images
	out2 := mediaOf(storeRow{"images": `["x.jpg", ""]`})
	if len(out2) != 1 || out2[0].(map[string]interface{})["key"] != "x.jpg" {
		t.Fatalf("images 回退异常: %#v", out2)
	}
}

func TestNormalizeTopics(t *testing.T) {
	got := NormalizeTopics([]interface{}{"#探店#", " ＃美食 ", "探店", "", 123, strings.Repeat("长", 20)})
	if len(got) != 3 {
		t.Fatalf("应去重并跳过空串，实际 %v", got)
	}
	if got[0] != "#探店#" || got[1] != "#美食#" || got[2] != "#"+strings.Repeat("长", 12)+"#" {
		t.Fatalf("话题归一异常: %v", got)
	}
	if l := NormalizeTopics("x"); len(l) != 0 {
		t.Fatalf("非数组应返回空: %v", l)
	}
	// 最多 8 个
	many := make([]interface{}, 12)
	for i := range many {
		many[i] = string(rune('a' + i))
	}
	if n := len(NormalizeTopics(many)); n != 8 {
		t.Fatalf("最多 8 个话题，实际 %d", n)
	}
}

func TestParseJSONObject(t *testing.T) {
	if got := parseJSONObject(`{"a":1}`); got["a"].(float64) != 1 {
		t.Fatal("字符串 JSON 解析失败")
	}
	if got := parseJSONObject([]byte(`{"b":2}`)); got["b"].(float64) != 2 {
		t.Fatal("[]byte JSON 解析失败")
	}
	in := map[string]interface{}{"c": 3}
	if got := parseJSONObject(in); got["c"] != 3 {
		t.Fatal("已解析对象应原样返回")
	}
	for _, bad := range []interface{}{nil, "not json", 123} {
		if got := parseJSONObject(bad); len(got) != 0 {
			t.Fatalf("非法输入 %#v 应返回空 map", bad)
		}
	}
}

func TestAsHelpers(t *testing.T) {
	if asString(nil) != "" || asString([]byte("x")) != "x" || asString(12) != "" {
		t.Fatal("asString 异常")
	}
	if asFloat("3.25") != 3.25 || asFloat(float32(1.5)) != 1.5 || asFloat(int64(2)) != 2 || asFloat("x") != 0 || asFloat(nil) != 0 {
		t.Fatal("asFloat 异常")
	}
	if asInt("4.9") != 4 || asInt(nil) != 0 {
		t.Fatal("asInt 异常")
	}
	if asInt64(int64(9)) != 9 || asInt64(float64(8)) != 8 || asInt64([]byte("7")) != 7 || asInt64("6") != 6 || asInt64(nil) != 0 {
		t.Fatal("asInt64 异常")
	}
	if asStringValue(nil) != "" || asStringValue(float64(3)) != "3" || asStringValue(true) != "true" || asStringValue(int(4)) != "4" {
		t.Fatal("asStringValue 异常")
	}
	if nullIfEmpty("") != nil || nullIfEmpty("x") != "x" || nullIfEmpty(nil) != nil {
		t.Fatal("nullIfEmpty 异常")
	}
	if firstNonEmpty("", " ", "a", "b") != "a" || firstNonEmpty("", " ") != "" {
		t.Fatal("firstNonEmpty 异常")
	}
	if truncateRunes("你好世界", 2) != "你好" || truncateRunes("ab", 5) != "ab" || stringLength("你好ab") != 4 {
		t.Fatal("truncateRunes/stringLength 异常")
	}
}

func TestMergeAndListHelpers(t *testing.T) {
	merged := mergeInt64([]interface{}{float64(1), "2", 3.0, "x"}, []int64{2, 4})
	want := []int64{1, 2, 3, 0, 4}
	if len(merged) != len(want) {
		t.Fatalf("mergeInt64=%v want %v", merged, want)
	}
	for i := range want {
		if merged[i] != want[i] {
			t.Fatalf("mergeInt64=%v want %v", merged, want)
		}
	}
	if got := filterTruthy([]interface{}{nil, "", "a", 0.0, "b"}); len(got) != 3 {
		t.Fatalf("filterTruthy=%v", got)
	}
	if placeholders(3) != "?,?,?" || placeholders(1) != "?" {
		t.Fatal("placeholders 异常")
	}
	if args := int64Args([]int64{1, 2}); len(args) != 2 || args[1].(int64) != 2 {
		t.Fatal("int64Args 异常")
	}
	if got := splitArrStrings([]interface{}{"a", 1, "b", nil}); len(got) != 2 || got[1] != "b" {
		t.Fatalf("splitArrStrings=%v", got)
	}
}

func TestTodayStrAndPrevDay(t *testing.T) {
	today := todayStr()
	if len(today) != 10 {
		t.Fatalf("todayStr 格式异常: %q", today)
	}
	if prev := prevDay("2026-03-01"); prev != "2026-02-28" {
		t.Fatalf("prevDay 跨月异常: %q", prev)
	}
	if prev := prevDay("2024-03-01"); prev != "2024-02-29" {
		t.Fatalf("prevDay 闰年异常: %q", prev)
	}
	if prev := prevDay("bad"); prev != "bad" {
		t.Fatalf("非法日期应原样返回: %q", prev)
	}
}

func TestParseArr(t *testing.T) {
	if a := parseArr(`[1,"x"]`); len(a) != 2 {
		t.Fatalf("字符串解析失败: %v", a)
	}
	if a := parseArr([]byte(`["y"]`)); len(a) != 1 {
		t.Fatalf("[]byte 解析失败: %v", a)
	}
	if a := parseArr([]interface{}{1}); len(a) != 1 {
		t.Fatal("已是数组应原样返回")
	}
	for _, bad := range []interface{}{nil, "not json", 123} {
		if a := parseArr(bad); len(a) != 0 {
			t.Fatalf("非法输入 %#v 应返回空切片", bad)
		}
	}
}

func TestOneOfIntsAndIsInt(t *testing.T) {
	if !oneOfInts(2, 0, 1, 2) || oneOfInts(3, 0, 1, 2) || oneOfInts(1.5, 1) || oneOfInts(math.NaN(), 0) {
		t.Fatal("oneOfInts 异常")
	}
	if !isInt(2) || isInt(2.1) || isInt(math.NaN()) {
		t.Fatal("isInt 异常")
	}
}

func TestToNumber(t *testing.T) {
	cases := []struct {
		in   interface{}
		want float64
		ok   bool
	}{
		{float64(1.5), 1.5, true}, {int(2), 2, true}, {int64(3), 3, true}, {" 4.5 ", 4.5, true},
		{"abc", 0, false}, {nil, 0, false}, {true, 0, false},
	}
	for _, c := range cases {
		v, ok := toNumber(c.in)
		if ok != c.ok || v != c.want {
			t.Fatalf("toNumber(%#v)=(%v,%v) want (%v,%v)", c.in, v, ok, c.want, c.ok)
		}
	}
}

func TestAsPositiveInt(t *testing.T) {
	if v, ok := asPositiveInt(int64(5)); !ok || v != 5 {
		t.Fatal("int64 正整数失败")
	}
	if v, ok := asPositiveInt(float64(3)); !ok || v != 3 {
		t.Fatal("float64 正整数失败")
	}
	if _, ok := asPositiveInt(float64(0)); ok {
		t.Fatal("0 不应为正整数")
	}
	if _, ok := asPositiveInt(float64(1.5)); ok {
		t.Fatal("小数不应为正整数")
	}
	if _, ok := asPositiveInt("5"); ok {
		t.Fatal("字符串不应被接受")
	}
}

func TestStrAndFormat(t *testing.T) {
	if str(nil) != "" || str("x") != "x" || str(float64(3.0)) != "3" || str(float64(3.5)) != "3.5" || str(int(1)) != "" {
		t.Fatal("str 异常")
	}
	if strconvFormat(2.25) != "2.25" {
		t.Fatal("strconvFormat 异常")
	}
}

func TestSplitCSVAndSliceN(t *testing.T) {
	if got := splitCSV(""); len(got) != 0 {
		t.Fatalf("空串应返回空切片: %v", got)
	}
	if got := splitCSV("a,b,c"); len(got) != 3 || got[2] != "c" {
		t.Fatalf("splitCSV=%v", got)
	}
	if got := sliceN([]string{"a", "b", "c"}, 2); len(got) != 2 {
		t.Fatalf("sliceN=%v", got)
	}
	if got := sliceN([]string{"a"}, 5); len(got) != 1 {
		t.Fatalf("sliceN 不足时原样返回: %v", got)
	}
}

func TestStrconvAndParseIntArray(t *testing.T) {
	if got := parseIntArray(`[0,1,"2",4]`); len(got) != 4 || got[0] != 0 || got[1] != 1 || got[2] != 2 || got[3] != 4 {
		t.Fatalf("parseIntArray 字符串=%v", got)
	}
	if got := parseIntArray([]byte(`[3]`)); len(got) != 1 || got[0] != 3 {
		t.Fatalf("parseIntArray []byte=%v", got)
	}
	if got := parseIntArray(nil); len(got) != 0 {
		t.Fatalf("nil 应返回空切片: %v", got)
	}
}

func TestAsFloatZeroAndIsDuplicateKey(t *testing.T) {
	if isDuplicateKey(nil) || isDuplicateKey(errString("other")) {
		t.Fatal("非重复键错误不应误判")
	}
	if !isDuplicateKey(errString("Error 1062: Duplicate entry")) || !isDuplicateKey(errString("Duplicate entry 'x'")) {
		t.Fatal("重复键错误应识别")
	}
}

type storeRow = map[string]interface{}

type errString string

func (e errString) Error() string { return string(e) }
