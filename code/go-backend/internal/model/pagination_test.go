package model

import "testing"

func TestNewPageQueryDefaultsAndClamp(t *testing.T) {
	cases := []struct {
		name               string
		page, size, def, m int
		wantPage, wantSize int
	}{
		{"defaults", 0, 0, 10, 50, 1, 10},
		{"negative", -3, -1, 20, 50, 1, 20},
		{"valid", 3, 15, 10, 50, 3, 15},
		{"size over max", 2, 999, 10, 50, 2, 50},
		{"max zero means no cap", 1, 500, 10, 0, 1, 500},
	}
	for _, c := range cases {
		q := NewPageQuery(c.page, c.size, c.def, c.m)
		if q.Page != c.wantPage || q.Size != c.wantSize {
			t.Fatalf("%s: got page=%d size=%d want %d/%d", c.name, q.Page, q.Size, c.wantPage, c.wantSize)
		}
	}
}

func TestOffset(t *testing.T) {
	q := PageQuery{Page: 1, Size: 10}
	if q.Offset() != 0 {
		t.Fatalf("第一页 offset 应为 0，实际 %d", q.Offset())
	}
	q = PageQuery{Page: 4, Size: 15}
	if q.Offset() != 45 {
		t.Fatalf("offset=%d want 45", q.Offset())
	}
}

func TestNewPageResult(t *testing.T) {
	q := NewPageQuery(2, 5, 10, 50)
	r := NewPageResult([]string{"a", "b"}, 12, q)
	if r.Total != 12 || r.Page != 2 || r.Size != 5 {
		t.Fatalf("分页结果字段异常: %+v", r)
	}
	if list, ok := r.List.([]string); !ok || len(list) != 2 {
		t.Fatalf("list 未透传: %#v", r.List)
	}
}
