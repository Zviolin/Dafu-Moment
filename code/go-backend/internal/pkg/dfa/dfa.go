// Package dfa 敏感词匹配（机审第一道关），对应 Node 版 utils/dfa.js。
// 词库来源 banned_word 表：level 1 替换 / 2 进人工 / 3 拦截。
package dfa

import (
	"strings"
	"sync"

	"github.com/dafu-shike/go-backend/internal/store"
)

type node struct {
	children map[rune]*node
	end      *entry
}

type entry struct {
	word  string
	level int
}

// Dfa 词典树（并发安全）
type Dfa struct {
	mu   sync.RWMutex
	root *node
}

// New 空词典
func New() *Dfa {
	return &Dfa{root: &node{children: map[rune]*node{}}}
}

// Rebuild 重建词库（管理员维护敏感词后调用）
func (d *Dfa) Rebuild(words []Word) {
	root := &node{children: map[rune]*node{}}
	for _, w := range words {
		if w.Word == "" {
			continue
		}
		n := root
		for _, ch := range strings.ToLower(w.Word) {
			child, ok := n.children[ch]
			if !ok {
				child = &node{children: map[rune]*node{}}
				n.children[ch] = child
			}
			n = child
		}
		n.end = &entry{word: w.Word, level: w.Level}
	}
	d.mu.Lock()
	d.root = root
	d.mu.Unlock()
}

// Word 词条
type Word struct {
	Word  string
	Level int
}

// Hit 命中
type Hit struct {
	Word  string
	Level int
}

// Result 扫描结果
type Result struct {
	Hits     []Hit
	Masked   string
	MaxLevel int
}

// Scan 扫描文本：返回命中词列表与打码后文本（与 Node 的最长匹配 + 跳段逻辑一致）
func (d *Dfa) Scan(text string) Result {
	d.mu.RLock()
	root := d.root
	d.mu.RUnlock()

	res := Result{Hits: []Hit{}, Masked: text}
	if text == "" || len(root.children) == 0 {
		return res
	}
	lower := []rune(strings.ToLower(text))
	masked := []rune(text)
	for i := 0; i < len(lower); i++ {
		n := root
		j := i
		var last *entry
		lastEnd := 0
		for j < len(lower) {
			child, ok := n.children[lower[j]]
			if !ok {
				break
			}
			n = child
			j++
			if n.end != nil {
				last = n.end
				lastEnd = j
			}
		}
		if last != nil {
			res.Hits = append(res.Hits, Hit{Word: last.word, Level: last.level})
			if last.level > res.MaxLevel {
				res.MaxLevel = last.level
			}
			for k := i; k < lastEnd; k++ {
				masked[k] = '*'
			}
			i = lastEnd - 1
		}
	}
	res.Masked = string(masked)
	return res
}

// LoadFromDB 从 banned_word 表加载词库并重建
func (d *Dfa) LoadFromDB(db *store.DB) error {
	rows, err := db.Query("SELECT word, level FROM banned_word")
	if err != nil {
		return err
	}
	words := make([]Word, 0, len(rows))
	for _, r := range rows {
		words = append(words, Word{Word: asStr(r["word"]), Level: store.ToInt(r["level"])})
	}
	d.Rebuild(words)
	return nil
}

func asStr(v interface{}) string {
	switch x := v.(type) {
	case string:
		return x
	case []byte:
		return string(x)
	}
	return ""
}
