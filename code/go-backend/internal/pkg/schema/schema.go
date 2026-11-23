// Package schema 运行时探测表/列是否存在（对应 Node 版 utils/schema.js）。
// 用途：可选表（privacy_setting 等）未落库时主链路降级，而不是 500。
package schema

import (
	"github.com/dafu-shike/go-backend/internal/store"
)

// HasTable 当前数据库是否存在该表
func HasTable(db *store.DB, name string) bool {
	row, err := db.QueryOne(
		"SELECT COUNT(*) c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", name)
	if err != nil || row == nil {
		return false
	}
	return store.ToInt(row["c"]) > 0
}

// HasColumn 表是否存在该列
func HasColumn(db *store.DB, table, column string) bool {
	row, err := db.QueryOne(
		"SELECT COUNT(*) c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
		table, column)
	if err != nil || row == nil {
		return false
	}
	return store.ToInt(row["c"]) > 0
}
