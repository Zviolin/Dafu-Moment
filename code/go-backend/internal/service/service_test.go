package service

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

func TestPushWeekKey(t *testing.T) {
	cases := []struct {
		date time.Time
		want string
	}{
		{time.Date(2026, 12, 10, 9, 0, 0, 0, time.Local), "2026-W50"}, // 周四
		{time.Date(2026, 12, 7, 9, 0, 0, 0, time.Local), "2026-W50"},  // 周一
		{time.Date(2026, 12, 13, 9, 0, 0, 0, time.Local), "2026-W50"}, // 周日属同周
		{time.Date(2026, 12, 14, 9, 0, 0, 0, time.Local), "2026-W51"},
	}
	for _, c := range cases {
		if got := pushWeekKey(c.date); got != c.want {
			t.Fatalf("pushWeekKey(%s)=%s want %s", c.date.Format("2006-01-02"), got, c.want)
		}
	}
}

func TestParseScopes(t *testing.T) {
	all, err := parseScopes(nil)
	if err != nil || len(all) != len(privacyScopes) {
		t.Fatalf("nil scope 应展开全部，got %v err %v", all, err)
	}
	set, err := parseScopes("journal,AI")
	if err != nil || !set["journal"] || !set["ai"] || len(set) != 2 {
		t.Fatalf("逗号列表解析错误：%v %v", set, err)
	}
	set, _ = parseScopes("all")
	if len(set) != len(privacyScopes) {
		t.Fatalf("all 应展开全部：%v", set)
	}
	if _, err := parseScopes("bad"); err == nil {
		t.Fatal("非法 scope 应报错")
	}
}

func TestNormalizeTags(t *testing.T) {
	got := normalizeTags([]interface{}{" 堂食 ", "", "一人食", 12345678901234567})
	if len(got) != 2 || got[0] != "堂食" || got[1] != "一人食" {
		t.Fatalf("normalizeTags=%v", got)
	}
	if normalizeTags("not-array") != nil {
		t.Fatal("非数组应返回 nil")
	}
}

func TestPresent(t *testing.T) {
	cases := []struct {
		v    interface{}
		want bool
	}{
		{nil, false}, {"", false}, {"  ", false},
		{"x", true}, {float64(0), true}, {false, true},
	}
	for _, c := range cases {
		if got := present(c.v); got != c.want {
			t.Fatalf("present(%#v)=%v want %v", c.v, got, c.want)
		}
	}
}

func TestDecodeJSONRows(t *testing.T) {
	rows := []map[string]interface{}{{"tags": `["堂食","可外卖"]`, "n": 1}}
	out := DecodeJSONRows(rows, "tags")
	arr, ok := out[0]["tags"].([]interface{})
	if !ok || len(arr) != 2 {
		t.Fatalf("JSON 列未解析：%#v", out[0]["tags"])
	}
	if out[0]["n"] != 1 {
		t.Fatal("非 JSON 列不应改动")
	}
	buf, _ := json.Marshal(out)
	if string(buf) != `[{"n":1,"tags":["堂食","可外卖"]}]` {
		t.Fatalf("序列化结果异常：%s", buf)
	}
}

func TestPushScheduleTick(t *testing.T) {
	at := func(y int, m time.Month, d, h int) time.Time {
		return time.Date(y, m, d, h, 0, 0, 0, time.Local)
	}
	var dailyCalls, weeklyCalls int
	st := &pushState{}
	tick := func(now time.Time) {
		pushScheduleTick(now, st,
			func() error { dailyCalls++; return nil },
			func() error { weeklyCalls++; return nil })
	}

	tick(at(2026, 12, 10, 7)) // 周四 7 点：不跑
	if dailyCalls != 0 || weeklyCalls != 0 {
		t.Fatalf("7 点不应推送：daily=%d weekly=%d", dailyCalls, weeklyCalls)
	}
	tick(at(2026, 12, 10, 8)) // 8 点：每日跑一次
	if dailyCalls != 1 || weeklyCalls != 0 {
		t.Fatalf("8 点应跑每日：daily=%d weekly=%d", dailyCalls, weeklyCalls)
	}
	tick(at(2026, 12, 10, 9)) // 同日重复 tick：不重复
	if dailyCalls != 1 {
		t.Fatalf("同日不应重复：daily=%d", dailyCalls)
	}
	tick(at(2026, 12, 11, 9)) // 次日：再跑
	if dailyCalls != 2 {
		t.Fatalf("次日应再跑：daily=%d", dailyCalls)
	}
	tick(at(2026, 12, 14, 7)) // 周一 7 点：不跑
	if weeklyCalls != 0 {
		t.Fatalf("周一 7 点不应跑周报：weekly=%d", weeklyCalls)
	}
	tick(at(2026, 12, 14, 8)) // 周一 8 点：每日 + 周报
	if dailyCalls != 3 || weeklyCalls != 1 {
		t.Fatalf("周一 8 点应跑每日+周报：daily=%d weekly=%d", dailyCalls, weeklyCalls)
	}
	tick(at(2026, 12, 14, 9)) // 同周重复：不再跑周报
	if weeklyCalls != 1 {
		t.Fatalf("同周不应重复周报：weekly=%d", weeklyCalls)
	}
	tick(at(2026, 12, 21, 8)) // 下周一：新周报
	if dailyCalls != 4 || weeklyCalls != 2 {
		t.Fatalf("下周一应跑：daily=%d weekly=%d", dailyCalls, weeklyCalls)
	}
}

func TestPushScheduleTickRetryOnFailure(t *testing.T) {
	at := time.Date(2026, 12, 10, 8, 0, 0, 0, time.Local)
	st := &pushState{}
	calls := 0
	fail := func() error { calls++; return fmt.Errorf("db down") }
	pushScheduleTick(at, st, fail, func() error { return nil })
	if calls != 1 || st.LastDaily != "" {
		t.Fatalf("失败不应记录状态：calls=%d last=%q", calls, st.LastDaily)
	}
	pushScheduleTick(at, st, func() error { calls++; return nil }, func() error { return nil })
	if calls != 2 || st.LastDaily != "2026-12-10" {
		t.Fatalf("失败后下一 tick 应重试并记录：calls=%d last=%q", calls, st.LastDaily)
	}
}

func TestRecommendedBit(t *testing.T) {
	cases := []struct {
		in   interface{}
		want int
	}{
		{nil, 0}, {"", 0}, {"  ", 0},
		{true, 1}, {false, 0},
		{"1", 1}, {"true", 1}, {"0", 1},
		{float64(0), 0}, {float64(1), 1},
	}
	for _, c := range cases {
		if got := recommendedBit(c.in); got != c.want {
			t.Fatalf("recommendedBit(%#v)=%d want %d", c.in, got, c.want)
		}
	}
}
