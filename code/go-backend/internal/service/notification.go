// Package service · 隐私设置与通知（对应 Node 版 settings/privacy/notification.service）。
// privacy_setting 等可选表未落库时主链路降级（读取缺省值、通知照常放行）。
package service

import (
	"database/sql"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// privacyDefaults 缺省值：匹配默认关闭，其余默认开启
var privacyDefaults = map[string]int{
	"behavior_analysis_allowed": 1,
	"notification_enabled":      1,
	"matching_allowed":          0,
	"diet_authorized":           1,
	"show_reviews":              1,
	"show_checkins":             1,
	"show_posts":                1,
}

// notification 类型 → 隐私开关列
var privacyColumns = map[string]string{
	"like":   "notify_like",
	"reply":  "notify_reply",
	"report": "notify_report",
	"audit":  "notify_audit",
	"mute":   "notify_audit",
	"ban":    "notify_audit",
	"appeal": "notify_audit",
}

// PrivacyAllowed 该用户是否允许接收某类通知（总开关 + 分类型开关，缺省允许）
func PrivacyAllowed(db *store.DB, userID int64, notifyType string) bool {
	if !schema.HasTable(db, "privacy_setting") {
		return true
	}
	if !settingsAllowed(db, userID, "notification_enabled") {
		return true // 列缺失时按允许处理
	}
	col, ok := privacyColumns[notifyType]
	if !ok {
		return true
	}
	return settingsAllowed(db, userID, col)
}

// settingsAllowed privacy_setting 某开关是否放行（行缺失/列缺失 → 允许）
func settingsAllowed(db *store.DB, userID int64, key string) bool {
	if !schema.HasColumn(db, "privacy_setting", key) {
		return true
	}
	row, err := db.QueryOne("SELECT "+key+" AS v FROM privacy_setting WHERE user_id = ?", userID)
	if err != nil {
		return true
	}
	if row == nil || row["v"] == nil {
		return true
	}
	return store.ToInt(row["v"]) == 1
}

// CreateNotification 创建通知（隐私开关关闭时静默跳过）
func CreateNotification(db *store.DB, userID int64, notifyType, title, content string, refType interface{}, refID interface{}) error {
	if !PrivacyAllowed(db, userID, notifyType) {
		return nil
	}
	return insertNotification(db.Exec, userID, notifyType, title, content, refType, refID)
}

func insertNotification(exec func(string, ...interface{}) (sql.Result, error), userID int64, notifyType, title, content string, refType, refID interface{}) error {
	_, err := exec(
		"INSERT INTO notification (user_id, type, title, content, ref_type, ref_id) VALUES (?, ?, ?, ?, ?, ?)",
		userID, notifyType, title, content, refType, refID)
	return err
}

// ListNotifications 我的通知（同类型 24h 窗口内合并，未读数单独返回）
func ListNotifications(db *store.DB, userID int64) (map[string]interface{}, error) {
	rows, err := db.Query(
		"SELECT id, type, title, content, ref_type, ref_id, read_at, created_at FROM notification WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
		userID)
	if err != nil {
		return nil, err
	}
	mergeMs := int64(24 * 3600 * 1000)
	list := make([]map[string]interface{}, 0)
	latestByType := map[string]map[string]interface{}{}
	latestAt := map[string]time.Time{}
	for _, r := range rows {
		at := parseTimeStrict(r["created_at"])
		group, ok := latestByType[asString(r["type"])]
		if ok && at.UnixMilli() >= latestAt[asString(r["type"])].Add(-time.Duration(mergeMs)*time.Millisecond).UnixMilli() {
			group["mergedCount"] = group["mergedCount"].(int) + 1
			continue
		}
		item := make(map[string]interface{}, len(r)+1)
		for k, v := range r {
			item[k] = v
		}
		item["mergedCount"] = 1
		latestByType[asString(r["type"])] = item
		latestAt[asString(r["type"])] = at
		list = append(list, item)
	}
	unreadRow, err := db.QueryOne(
		"SELECT COUNT(*) c FROM notification WHERE user_id = ? AND read_at IS NULL", userID)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"list": list, "unread": store.ToInt(unreadRow["c"])}, nil
}

// MarkAllNotificationsRead 全部标记已读
func MarkAllNotificationsRead(db *store.DB, userID int64) error {
	_, err := db.Exec("UPDATE notification SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL", userID)
	return err
}

// MarkNotificationRead 单条标记已读（仅本人；幂等）
func MarkNotificationRead(db *store.DB, userID, id int64) error {
	_, err := db.Exec(
		"UPDATE notification SET read_at = NOW() WHERE id = ? AND user_id = ? AND read_at IS NULL", id, userID)
	return err
}

func parseTimeStrict(v interface{}) time.Time {
	s := asString(v)
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.000Z", "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t
		}
	}
	return time.Time{}
}
