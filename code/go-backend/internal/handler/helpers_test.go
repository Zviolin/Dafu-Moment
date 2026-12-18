package handler

import (
	"encoding/json"
	"math"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealthEnvelope(t *testing.T) {
	h := &ContentHandler{}
	rec := httptest.NewRecorder()
	h.Health(rec, httptest.NewRequest("GET", "/api/health", nil))
	if rec.Code != 200 {
		t.Fatalf("HTTP=%d", rec.Code)
	}
	var body map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("非法 JSON: %v", err)
	}
	if body["code"].(float64) != 0 {
		t.Fatalf("code=%v", body["code"])
	}
	data := body["data"].(map[string]interface{})
	if data["status"] != "up" {
		t.Fatalf("status=%v", data["status"])
	}
	if ts, ok := data["time"].(string); !ok || !strings.HasSuffix(ts, "Z") {
		t.Fatalf("time 应为 UTC ISO8601（Z 结尾）: %v", data["time"])
	}
}

func TestPageInt(t *testing.T) {
	cases := []struct {
		in   string
		def  int
		want int
	}{
		{"", 1, 1},
		{"3", 1, 3},
		{"0", 1, 1},
		{"-5", 2, 2},
		{"abc", 1, 1},
		{"1.5", 1, 1},
		{"999999999999999999999999", 7, 7},
	}
	for _, c := range cases {
		if got := pageInt(c.in, c.def); got != c.want {
			t.Fatalf("pageInt(%q,%d)=%d want %d", c.in, c.def, got, c.want)
		}
	}
}

func TestParseNumberValue(t *testing.T) {
	cases := []struct {
		in     interface{}
		want   float64
		wantOK bool
	}{
		{nil, 0, false},
		{float64(3.5), 3.5, true},
		{int(2), 2, true},
		{int64(4), 4, true},
		{" 2.5 ", 2.5, true},
		{"abc", 0, false},
		{true, 1, true},
		{false, 0, true},
		{math.NaN(), 0, false},
	}
	for _, c := range cases {
		got, ok := parseNumberValue(c.in)
		if ok != c.wantOK || (ok && got != c.want) {
			t.Fatalf("parseNumberValue(%#v)=(%v,%v) want (%v,%v)", c.in, got, ok, c.want, c.wantOK)
		}
	}
}

func TestIsInteger(t *testing.T) {
	if !isInteger(3) || !isInteger(0) || !isInteger(-7) {
		t.Fatal("整数应判为整数")
	}
	if isInteger(3.5) || isInteger(math.NaN()) {
		t.Fatal("小数/NaN 不应判为整数")
	}
}

func TestTruthy(t *testing.T) {
	cases := []struct {
		in   interface{}
		want bool
	}{
		{nil, false}, {false, false}, {true, true}, {float64(0), false}, {float64(1), true},
		{int(0), false}, {int(2), true}, {int64(0), false}, {int64(-1), true},
		{"", false}, {"0", true}, {"false", true},
	}
	for _, c := range cases {
		if got := truthy(c.in); got != c.want {
			t.Fatalf("truthy(%#v)=%v want %v", c.in, got, c.want)
		}
	}
}

func TestStringValueAndList(t *testing.T) {
	if stringValue(nil) != "" || stringValue("x") != "x" || stringValue(float64(2)) != "2" || stringValue(true) != "true" {
		t.Fatal("stringValue 转换异常")
	}
	got := stringList([]interface{}{"a", float64(1), "b", "c", "d"}, 3)
	if len(got) != 3 || got[0] != "a" || got[1] != "1" || got[2] != "b" {
		t.Fatalf("stringList=%v", got)
	}
	if l := stringList("not-array", 3); len(l) != 0 {
		t.Fatalf("非数组应返回空切片: %v", l)
	}
}

func TestTruncateRune(t *testing.T) {
	if truncateRune("你好世界", 2) != "你好" {
		t.Fatal("应按字符（rune）截断中文")
	}
	if truncateRune("abc", 10) != "abc" {
		t.Fatal("未超长应原样返回")
	}
	if truncateRune("", 3) != "" {
		t.Fatal("空串应返回空串")
	}
}

func TestStrOrEmptyAndNumValue(t *testing.T) {
	if strOrEmpty("x") != "x" || strOrEmpty(nil) != "" || strOrEmpty(123) != "" {
		t.Fatal("strOrEmpty 异常")
	}
	if v := numValue("12.5"); v != 12.5 {
		t.Fatalf("numValue 数字串=%v", v)
	}
	if v := numValue("abc"); v != 0 {
		t.Fatalf("numValue 非法值应回落 0，实际 %v", v)
	}
}

func TestToInt64(t *testing.T) {
	cases := []struct {
		in   interface{}
		want int64
	}{
		{int64(5), 5}, {float64(6), 6}, {int(7), 7}, {"8", 8}, {"x", 0}, {nil, 0},
	}
	for _, c := range cases {
		if got := toInt64(c.in); got != c.want {
			t.Fatalf("toInt64(%#v)=%d want %d", c.in, got, c.want)
		}
	}
}

func TestStatusOf(t *testing.T) {
	if statusOf(map[string]interface{}{"status": int64(2)}) != 2 {
		t.Fatal("statusOf int64 失败")
	}
	if statusOf(map[string]interface{}{"status": float64(1)}) != 1 {
		t.Fatal("statusOf float64 失败")
	}
	if statusOf(map[string]interface{}{}) != 0 {
		t.Fatal("缺 status 应返回 0")
	}
}
