// Package service · 个性化推送（对应 Node 版 push.service.js）：
// 每日口味灵感 / 每周干饭周报，7 天去重，管理端可手动触发，调度器每 30 分钟检查。
package service

import (
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/store"
)

// pushedRecently 7 天内是否已推送过同类内容
func pushedRecently(db *store.DB, userID int64, refType string) bool {
	row, err := db.QueryOne(
		"SELECT COUNT(*) AS n FROM notification\n"+
			" WHERE user_id = ? AND type = 'push' AND ref_type = ? AND created_at > NOW() - INTERVAL 7 DAY",
		userID, refType)
	if err != nil || row == nil {
		return false
	}
	return store.ToInt(row["n"]) > 0
}

// pushTasteProfile 用户口味画像：收藏品类 + 已评价档口品类 Top2
func pushTasteProfile(db *store.DB, userID int64) ([]string, error) {
	rows, err := db.Query(
		"(SELECT s.category AS c, COUNT(*) AS w\n"+
			"  FROM favorite f JOIN station s ON s.id = f.subject_id\n"+
			"  WHERE f.user_id = ? AND f.subject_type = 1\n"+
			"  GROUP BY s.category)\n"+
			" UNION ALL\n"+
			" (SELECT s.category AS c, COUNT(*) AS w\n"+
			"  FROM review r JOIN station s ON s.id = r.subject_id\n"+
			"  WHERE r.user_id = ? AND r.subject_type = 1 AND r.status = 0\n"+
			"  GROUP BY s.category)\n"+
			" ORDER BY w DESC LIMIT 4", userID, userID)
	if err != nil {
		return nil, err
	}
	seen := []string{}
	for _, r := range rows {
		k := strings.TrimSpace(strings.Split(asString(r["c"]), "/")[0])
		dup := false
		for _, s := range seen {
			if s == k {
				dup = true
				break
			}
		}
		if k != "" && !dup {
			seen = append(seen, k)
		}
		if len(seen) >= 2 {
			break
		}
	}
	return seen, nil
}

// pushMatchDishes 按口味匹配高分未尝试菜品 Top3
func pushMatchDishes(db *store.DB, userID int64, tastes []string) ([]store.Row, error) {
	like := "%"
	if len(tastes) > 0 {
		like = "%" + tastes[0] + "%"
	}
	return db.Query(
		"SELECT d.id, d.name, d.price, s.name AS station_name, c.name AS canteen_name,\n"+
			"        sm.rating_avg, sm.review_count\n"+
			" FROM dish d\n"+
			" JOIN station s ON s.id = d.station_id\n"+
			" JOIN canteen c ON c.id = s.canteen_id\n"+
			" JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id\n"+
			" WHERE d.status = 0 AND c.enabled = 1 AND sm.review_count > 0 AND sm.rating_avg >= 4.3\n"+
			"   AND d.id NOT IN (SELECT subject_id FROM favorite WHERE user_id = ? AND subject_type = 0)\n"+
			"   AND d.id NOT IN (SELECT subject_id FROM review WHERE user_id = ? AND subject_type = 0 AND status = 0)\n"+
			" ORDER BY (s.category LIKE ?) DESC, sm.rating_avg DESC, sm.review_count DESC\n"+
			" LIMIT 3", userID, userID, like)
}

// PushDailyDigest 每日口味灵感推送
func PushDailyDigest(db *store.DB) (map[string]interface{}, error) {
	users, err := db.Query(
		"SELECT id FROM `user`\n" +
			" WHERE status = 0 AND last_login_at > NOW() - INTERVAL 30 DAY")
	if err != nil {
		return nil, err
	}
	pushed := 0
	for _, u := range users {
		uid := asInt64(u["id"])
		if pushedRecently(db, uid, "digest") {
			continue
		}
		tastes, err := pushTasteProfile(db, uid)
		if err != nil {
			return nil, err
		}
		dishes, err := pushMatchDishes(db, uid, tastes)
		if err != nil {
			return nil, err
		}
		if len(dishes) == 0 {
			continue
		}
		head := "按全站口碑"
		if len(tastes) > 0 {
			head = "按你常吃的「" + strings.Join(tastes, "、") + "」"
		}
		lines := make([]string, 0, 3)
		for i, d := range dishes {
			if i >= 3 {
				break
			}
			lines = append(lines, fmt.Sprintf("%d. %s（%s · %s）%v 元，评分 %.1f",
				i+1, asString(d["name"]), asString(d["station_name"]), asString(d["canteen_name"]),
				asFloat(d["price"]), asFloat(d["rating_avg"])))
		}
		content := head + "，这几道高分菜你还没试过：\n" + strings.Join(lines, "\n")
		if _, err := db.Exec(
			"INSERT INTO notification (user_id, type, title, content, ref_type, ref_id) VALUES (?, ?, ?, ?, ?, ?)",
			uid, "push", "今日干饭灵感", content, "digest", dishes[0]["id"]); err != nil {
			return nil, err
		}
		pushed++
	}
	return map[string]interface{}{"users": len(users), "pushed": pushed}, nil
}

// PushWeeklyReport 每周干饭周报推送（上周有活动才推）
func PushWeeklyReport(db *store.DB) (map[string]interface{}, error) {
	users, err := db.Query(
		"SELECT u.id,\n" +
			"        (SELECT COUNT(*) FROM review r WHERE r.user_id = u.id AND r.status = 0\n" +
			"            AND r.created_at >= CURDATE() - INTERVAL WEEKDAY(CURDATE()) + 7 DAY\n" +
			"            AND r.created_at < CURDATE() - INTERVAL WEEKDAY(CURDATE()) DAY) AS reviews,\n" +
			"        (SELECT COALESCE(SUM(r.up_count), 0) FROM review r WHERE r.user_id = u.id AND r.status = 0\n" +
			"            AND r.created_at >= CURDATE() - INTERVAL WEEKDAY(CURDATE()) + 7 DAY\n" +
			"            AND r.created_at < CURDATE() - INTERVAL WEEKDAY(CURDATE()) DAY) AS ups,\n" +
			"        (SELECT COUNT(*) FROM favorite f WHERE f.user_id = u.id\n" +
			"            AND f.created_at >= CURDATE() - INTERVAL WEEKDAY(CURDATE()) + 7 DAY\n" +
			"            AND f.created_at < CURDATE() - INTERVAL WEEKDAY(CURDATE()) DAY) AS favs\n" +
			" FROM `user` u\n" +
			" WHERE u.status = 0\n" +
			"   AND u.last_login_at > NOW() - INTERVAL 30 DAY")
	if err != nil {
		return nil, err
	}
	pushed := 0
	for _, u := range users {
		reviews, ups, favs := store.ToInt(u["reviews"]), store.ToInt(u["ups"]), store.ToInt(u["favs"])
		if reviews == 0 && ups == 0 && favs == 0 {
			continue
		}
		uid := asInt64(u["id"])
		if pushedRecently(db, uid, "report") {
			continue
		}
		parts := []string{}
		if reviews > 0 {
			parts = append(parts, fmt.Sprintf("写了 %d 条评价", reviews))
		}
		if ups > 0 {
			parts = append(parts, fmt.Sprintf("收获 %d 个赞", ups))
		}
		if favs > 0 {
			parts = append(parts, fmt.Sprintf("新收藏 %d 道菜", favs))
		}
		content := "上周你" + strings.Join(parts, "、") + "，继续保持，期末一起解锁「干饭王」头衔！"
		if _, err := db.Exec(
			"INSERT INTO notification (user_id, type, title, content, ref_type) VALUES (?, ?, ?, ?, ?)",
			uid, "push", "上周干饭周报", content, "report"); err != nil {
			return nil, err
		}
		pushed++
	}
	return map[string]interface{}{"users": len(users), "pushed": pushed}, nil
}

// PushRunOnce 手动触发（daily/weekly/both）
func PushRunOnce(db *store.DB, kind string) (map[string]interface{}, error) {
	out := map[string]interface{}{}
	if kind == "daily" || kind == "both" {
		daily, err := PushDailyDigest(db)
		if err != nil {
			return nil, err
		}
		out["daily"] = daily
	}
	if kind == "weekly" || kind == "both" {
		weekly, err := PushWeeklyReport(db)
		if err != nil {
			return nil, err
		}
		out["weekly"] = weekly
	}
	return out, nil
}

/* ---------------- 调度器 ---------------- */

func pushDateKey(t time.Time) string {
	return t.Format("2006-01-02")
}

// pushWeekKey 本地日期所在 ISO 周标签 YYYY-Wnn（周一起始，与 Node 版同算法）
func pushWeekKey(t time.Time) string {
	monday := t.AddDate(0, 0, -((int(t.Weekday()) + 6) % 7))
	onejan := time.Date(monday.Year(), 1, 1, 0, 0, 0, 0, monday.Location())
	days := monday.Sub(onejan).Hours() / 24
	w := int(math.Ceil((days + float64(onejan.Weekday()) + 1) / 7))
	return fmt.Sprintf("%d-W%02d", monday.Year(), w)
}

// pushState 调度内存状态（重启即视为未跑，启动补跑自愈）
type pushState struct {
	LastDaily  string
	LastWeekly string
}

// pushScheduleTick 单次调度判定（注入 now / 执行函数，便于单元测试）：
//   - 每日：8 点后当天未跑 → 跑；失败不记状态，下个 tick 重试
//   - 每周：周一 8 点后本周标签未跑 → 跑
func pushScheduleTick(now time.Time, st *pushState, daily, weekly func() error) {
	morning := now.Hour() >= 8
	today := pushDateKey(now)
	wk := pushWeekKey(now)
	if morning && st.LastDaily != today {
		if err := daily(); err != nil {
			log.Printf("[push-scheduler] daily: %v", err)
		} else {
			st.LastDaily = today
		}
	}
	if now.Weekday() == time.Monday && morning && st.LastWeekly != wk {
		if err := weekly(); err != nil {
			log.Printf("[push-scheduler] weekly: %v", err)
		} else {
			st.LastWeekly = wk
		}
	}
}

// StartPushScheduler 每 30 分钟检查一次：8 点后当天未跑则补跑；周一补上周周报
func StartPushScheduler(db *store.DB) {
	st := &pushState{}
	check := func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[push-scheduler] %v", r)
			}
		}()
		pushScheduleTick(time.Now(), st,
			func() error { _, err := PushDailyDigest(db); return err },
			func() error { _, err := PushWeeklyReport(db); return err })
	}
	go func() {
		timer := time.NewTimer(15 * time.Second)
		<-timer.C
		check()
		ticker := time.NewTicker(30 * time.Minute)
		for range ticker.C {
			check()
		}
	}()
}
