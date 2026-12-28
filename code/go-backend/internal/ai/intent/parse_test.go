package intent

import (
	"reflect"
	"testing"
)

func TestParseConditionsTaste(t *testing.T) {
	cases := []struct {
		q       string
		keyword string
		taste   [][]string
		mild    bool
	}{
		{"想吃辣的", "", [][]string{{"偏辣", "香辣"}}, false},
		{"想吃麻辣的", "", [][]string{{"偏辣", "香辣", "微麻"}}, false},
		{"麻烦推荐一下好吃的", "", nil, false},
		{"想吃清淡的", "", [][]string{{"清淡", "少油"}}, false},
		{"酸甜口的", "", [][]string{{"酸甜"}}, false},
		{"不想吃辣", "", nil, true},
		{"想吃麻辣烫", "麻辣烫", nil, false},
		{"想吃火锅", "火锅", nil, false},
		{"想吃日料", "日式", nil, false},
	}
	for _, c := range cases {
		got := ParseConditions(c.q)
		if got.Keyword != c.keyword || !reflect.DeepEqual(got.Taste, c.taste) || got.Mild != c.mild {
			t.Fatalf("%q: got keyword=%q mild=%v taste=%v, want keyword=%q mild=%v taste=%v",
				c.q, got.Keyword, got.Mild, got.Taste, c.keyword, c.mild, c.taste)
		}
	}
}
