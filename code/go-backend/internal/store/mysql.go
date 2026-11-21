// Package store 数据访问层。手写 SQL（与 Node 版同源），不做 ORM。
//
// 关键兼容点（与 Node 的 db/pool.js 保持一致）：
//   - charset utf8mb4_general_ci
//   - 会议时区 +08:00
//   - DECIMAL 输出为 float64（Node 用 decimalNumbers: true）
//   - DATETIME 输出为 UTC ISO 字符串（Node 用 dateStrings: false → res.json 序列化）
//   - 允许 caching_sha2_password 的公钥检索（MySQL 8 默认认证插件）
package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"

	"github.com/dafu-shike/go-backend/internal/config"
)

// DB 数据库访问器
type DB struct {
	*sql.DB
}

// Row 一行结果（列名 → 已归一化的值），便于与 Node 的 rows 直接对齐。
// 使用类型别名（而非命名类型），这样 []Row 与 []map[string]interface{} 完全等价，
// service 层可直接用 map 语义处理，无需来回转换。
type Row = map[string]interface{}

// Open 建立连接池
func Open(c *config.MySQLConfig) (*DB, error) {
	dsn := fmt.Sprintf(
		"%s:%s@tcp(%s:%d)/%s?charset=utf8mb4&collation=utf8mb4_general_ci&parseTime=true&loc=Asia%%2FShanghai&multiStatements=true&timeout=10s",
		c.User, c.Password, c.Host, c.Port, c.Database,
	)
	// 说明：go-sql-driver/mysql 对 MySQL 8 的 caching_sha2_password 是自动处理公钥交换的，
	// 不需要 Node 版 mysql2 的 allowPublicKeyRetrieval 参数（那是 mysql2 专有选项，
	// 传到 MySQL 会被当成系统变量而报 Unknown system variable）。
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(time.Hour)
	if err := db.Ping(); err != nil {
		return nil, err
	}
	return &DB{db}, nil
}

// normalize 把驱动返回值转成与 Node/mysql2 相同的 JSON 形态。
// 关键：不能靠「内容像数字」来判断类型 —— 学号/手机号这类 VARCHAR 全数字串
// 会被误转成 float64，输出成 JSON 数字而非字符串（mysql2 对 VARCHAR 一律保留字符串）。
// 因此按列的真实数据库类型决定是否转 float64。
func normalize(v interface{}, typeName string) interface{} {
	switch x := v.(type) {
	case []byte:
		s := string(x)
		if isDecimalType(typeName) {
			return toFloat(s)
		}
		return s
	case string:
		if isDecimalType(typeName) {
			return toFloat(x)
		}
		return x
	case time.Time:
		// 与 Node 的 Date.toJSON() 一致：UTC ISO8601，带 Z
		return x.UTC().Format("2006-01-02T15:04:05.000Z")
	case int64:
		return x
	case float64:
		return x
	case bool:
		return x
	case nil:
		return nil
	default:
		return x
	}
}

// isDecimalType 需要转 float64 的列类型（对应 mysql2 的 decimalNumbers: true）
func isDecimalType(t string) bool {
	switch t {
	case "DECIMAL", "NEWDECIMAL", "NUMERIC", "FLOAT", "DOUBLE", "REAL":
		return true
	}
	return false
}

func toFloat(s string) float64 {
	var f float64
	_, err := fmt.Sscanf(s, "%g", &f)
	if err != nil {
		return 0
	}
	return f
}

// ToInt 数值列转 int（兼容驱动可能返回的多种数值类型）
func ToInt(v interface{}) int {
	switch x := v.(type) {
	case int64:
		return int(x)
	case int:
		return x
	case float64:
		return int(x)
	case []byte:
		return int(toFloat(string(x)))
	case string:
		return int(toFloat(x))
	}
	return 0
}

// Query 执行查询，返回归一化后的行集合
func (d *DB) Query(query string, args ...interface{}) ([]Row, error) {
	rows, err := d.DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	// 列的真实数据库类型（DECIMAL/JSON/VARCHAR…），用于正确还原数值/字符串
	colTypes, err := rows.ColumnTypes()
	if err != nil {
		return nil, err
	}
	types := make([]string, len(cols))
	for i, ct := range colTypes {
		types[i] = strings.ToUpper(ct.DatabaseTypeName())
	}

	// 初始化为空切片（而非 nil）：JSON 序列化时输出 []，与 Node 的 rows 一致。
	// nil 切片会被 encoding/json 序列化成 null，前端拿到 null 会崩。
	out := make([]Row, 0)
	for rows.Next() {
		vals := make([]interface{}, len(cols))
		ptrs := make([]interface{}, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		row := make(Row, len(cols))
		for i, c := range cols {
			row[c] = normalize(vals[i], types[i])
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// QueryOne 查询单行，无结果返回 nil
func (d *DB) QueryOne(query string, args ...interface{}) (Row, error) {
	rows, err := d.Query(query, args...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return rows[0], nil
}

// BeginTx 开启事务（调用方负责 Commit/Rollback）
func (d *DB) BeginTx(ctx context.Context) (*sql.Tx, error) {
	return d.DB.BeginTx(ctx, nil)
}

// Exec 执行写语句
func (d *DB) Exec(query string, args ...interface{}) (sql.Result, error) {
	return d.DB.Exec(query, args...)
}
