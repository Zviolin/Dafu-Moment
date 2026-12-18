package dfa

import (
	"strings"
	"testing"
)

func newDict(words ...Word) *Dfa {
	d := New()
	d.Rebuild(words)
	return d
}

func TestScanEmptyText(t *testing.T) {
	d := newDict(Word{"难吃", 1})
	res := d.Scan("")
	if res.Masked != "" || len(res.Hits) != 0 || res.MaxLevel != 0 {
		t.Fatalf("空文本应原样返回: %+v", res)
	}
}

func TestScanEmptyDictPassThrough(t *testing.T) {
	d := New()
	text := "这家店真的难吃"
	res := d.Scan(text)
	if res.Masked != text || len(res.Hits) != 0 || res.MaxLevel != 0 {
		t.Fatalf("空词库不应误伤: %+v", res)
	}
}

func TestScanLevel1Masks(t *testing.T) {
	d := newDict(Word{"难吃", 1}, Word{"踩雷", 1})
	res := d.Scan("这家真的难吃，不推荐")
	if res.MaxLevel != 1 || len(res.Hits) != 1 || res.Hits[0].Word != "难吃" {
		t.Fatalf("命中异常: %+v", res)
	}
	if res.Masked != "这家真的**，不推荐" {
		t.Fatalf("打码异常: %q", res.Masked)
	}
}

func TestScanLongestMatch(t *testing.T) {
	d := newDict(Word{"垃圾", 2}, Word{"垃圾窗口", 3})
	res := d.Scan("这个垃圾窗口太差了")
	if len(res.Hits) != 1 || res.Hits[0].Word != "垃圾窗口" || res.MaxLevel != 3 {
		t.Fatalf("应最长匹配且取最高级别: %+v", res)
	}
	if res.Masked != "这个****太差了" {
		t.Fatalf("打码长度应按最长词: %q", res.Masked)
	}
}

func TestScanCaseInsensitive(t *testing.T) {
	d := newDict(Word{"BadWord", 2})
	res := d.Scan("hello badword!")
	if res.MaxLevel != 2 || !strings.Contains(res.Masked, "*") {
		t.Fatalf("大小写不敏感匹配失败: %+v", res)
	}
	if strings.Contains(strings.ToLower(res.Masked), "badword") {
		t.Fatalf("命中词应被打码: %q", res.Masked)
	}
}

func TestScanMultipleHits(t *testing.T) {
	d := newDict(Word{"难吃", 1}, Word{"垃圾窗口", 2}, Word{"加我微信", 3})
	res := d.Scan("难吃，垃圾窗口，加我微信")
	if len(res.Hits) != 3 {
		t.Fatalf("应命中 3 个词: %+v", res.Hits)
	}
	if res.MaxLevel != 3 {
		t.Fatalf("MaxLevel=%d want 3", res.MaxLevel)
	}
	if res.Masked != "**，****，****" {
		t.Fatalf("Masked=%q", res.Masked)
	}
}

func TestScanNoMatchUnchanged(t *testing.T) {
	d := newDict(Word{"傻逼", 2})
	text := "食堂二楼新开了一家麻辣烫，味道不错"
	res := d.Scan(text)
	if res.Masked != text || len(res.Hits) != 0 {
		t.Fatalf("未命中不应改动: %+v", res)
	}
}

func TestRebuildReplacesDictionary(t *testing.T) {
	d := newDict(Word{"旧词", 2})
	d.Rebuild([]Word{{"新词", 1}})
	if res := d.Scan("旧词还在吗"); len(res.Hits) != 0 {
		t.Fatalf("重建后旧词应失效: %+v", res)
	}
	if res := d.Scan("新词"); res.MaxLevel != 1 || res.Masked != "**" {
		t.Fatalf("重建后新词应生效: %+v", res)
	}
}

func TestRebuildSkipsEmptyWord(t *testing.T) {
	d := newDict(Word{"", 3}, Word{"有效", 1})
	res := d.Scan("有效")
	if res.Masked != "**" {
		t.Fatalf("空词应被跳过: %+v", res)
	}
}
