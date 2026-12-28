// Package service · 宠物养成（对应 Node 版 pet.service.js）。
// 每用户一只宠物（懒创建）；喂食道具优先、无道具扣 10 金币；装扮真实购买。
package service

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	feedExp       = 10
	feedCoinPrice = 10
	expPerLevel   = 50
)

// PetService 宠物服务
type PetService struct {
	db *store.DB
}

// NewPetService 构造
func NewPetService(db *store.DB) *PetService {
	return &PetService{db: db}
}

func levelOf(exp int) int {
	lv := exp/expPerLevel + 1
	if lv > 20 {
		lv = 20
	}
	return lv
}

// coinBalance 金币余额（可选事务）
func (s *PetService) coinBalance(userID int64) (int, error) {
	row, err := s.db.QueryOne(
		"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1", userID)
	if err != nil || row == nil {
		return 0, err
	}
	return store.ToInt(row["balance_after"]), nil
}

// moodOf 福宝心情与「是否从未投喂」
func moodOf(lastFedAt, createdAt interface{}) (string, bool) {
	fedNever := lastFedAt == nil || asString(lastFedAt) == ""
	since := lastFedAt
	if fedNever {
		since = createdAt
	}
	hours := 999.0
	if t := parseTimeStrict(since); !t.IsZero() {
		hours = time.Since(t).Hours()
	}
	if fedNever && hours < 24 {
		return "normal", true
	}
	if hours < 12 {
		return "happy", fedNever
	}
	if hours < 24 {
		return "normal", fedNever
	}
	return "hungry", fedNever
}

// ensurePet 懒创建宠物并返回原始行（含点亮天数）
func (s *PetService) ensurePet(userID int64) (store.Row, error) {
	if _, err := s.db.Exec("INSERT IGNORE INTO pet (user_id) VALUES (?)", userID); err != nil {
		return nil, err
	}
	return s.db.QueryOne(
		`SELECT p.*, DATEDIFF(CURDATE(), DATE(p.created_at)) + 1 AS lit_days
         FROM pet p WHERE p.user_id = ?`, userID)
}

// State 宠物状态（含金币、装扮目录、心情）
func (s *PetService) State(userID int64) (map[string]interface{}, error) {
	p, err := s.ensurePet(userID)
	if err != nil {
		return nil, err
	}
	coins, err := s.coinBalance(userID)
	if err != nil {
		return nil, err
	}
	dressRows, err := s.db.Query(
		`SELECT d.id, d.name, d.price, d.min_level, d.image, d.sort,
                (ud.user_id IS NOT NULL) AS owned
         FROM pet_dress d
         LEFT JOIN user_dress ud ON ud.dress_id = d.id AND ud.user_id = ?
         ORDER BY d.sort, d.id`, userID)
	if err != nil {
		return nil, err
	}
	exp := store.ToInt(p["exp"])
	level := levelOf(exp)
	mood, fedNever := moodOf(p["last_fed_at"], p["created_at"])
	dresses := make([]map[string]interface{}, 0, len(dressRows))
	activeDress := asString(p["dress_id"])
	for _, d := range dressRows {
		minLevel := store.ToInt(d["min_level"])
		if minLevel == 0 {
			minLevel = 1
		}
		dresses = append(dresses, map[string]interface{}{
			"id": d["id"], "name": d["name"], "price": store.ToInt(d["price"]),
			"min_level": minLevel, "image": asString(d["image"]),
			"owned":  store.ToInt(d["owned"]) == 1,
			"active": activeDress != "" && activeDress == asString(d["id"]),
			"locked": level < minLevel,
		})
	}
	expNext := level * expPerLevel
	if level >= 20 {
		expNext = 0
	}
	litDays := store.ToInt(p["lit_days"])
	if litDays < 1 {
		litDays = 1
	}
	var dressID interface{}
	if activeDress != "" {
		dressID = activeDress
	}
	return map[string]interface{}{
		"name": p["name"], "level": level, "exp": exp,
		"exp_next": expNext, "exp_level_base": (level - 1) * expPerLevel,
		"props": store.ToInt(p["props"]), "coins": coins, "lit_days": litDays,
		"feed_total": store.ToInt(p["feed_total"]), "dress_id": dressID,
		"mood": mood, "fed_never": fedNever, "last_fed_at": p["last_fed_at"],
		"feed_price": feedCoinPrice, "dresses": dresses,
	}, nil
}

// Feed 喂食（道具优先；无道具扣 10 金币）
func (s *PetService) Feed(ctx context.Context, userID int64) (map[string]interface{}, error) {
	// 宠物行先以自动提交方式懒创建：若放在事务里 INSERT IGNORE，会先持有共享锁再升级排他锁，
	// 并发喂食时互相等待形成死锁（50001）。
	if _, err := s.db.Exec("INSERT IGNORE INTO pet (user_id) VALUES (?)", userID); err != nil {
		return nil, err
	}
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	// 统一锁域：先锁 user 行（与任务领取/签到共用同一把锁），避免并发记账余额错乱
	if _, err := tx.ExecContext(ctx, "SELECT id FROM `user` WHERE id = ? FOR UPDATE", userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	costType := "prop"
	costAmount := 1
	var props, exp, feedTotal int
	row := tx.QueryRowContext(ctx, "SELECT props, exp, feed_total FROM pet WHERE user_id = ? FOR UPDATE", userID)
	if err := row.Scan(&props, &exp, &feedTotal); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if props > 0 {
		if _, err := tx.ExecContext(ctx, "UPDATE pet SET props = props - 1 WHERE user_id = ?", userID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	} else {
		var prev int
		cRow := tx.QueryRowContext(ctx,
			"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE", userID)
		_ = cRow.Scan(&prev)
		if prev < feedCoinPrice {
			_ = tx.Rollback()
			return nil, response.Invalid(
				"喂养道具不足：每日首次签到可领取 1 个道具，也可用 " + itoaInt(feedCoinPrice) + " 金币喂养（当前 " + itoaInt(prev) + " 金币）")
		}
		if _, err := tx.ExecContext(ctx,
			"INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, biz_id, balance_after, remark) "+
				"VALUES (?, 2, ?, 2, NULL, ?, '宠物喂食')", userID, feedCoinPrice, prev-feedCoinPrice); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		costType = "coin"
		costAmount = feedCoinPrice
	}
	if _, err := tx.ExecContext(ctx,
		"UPDATE pet SET exp = exp + ?, feed_total = feed_total + 1, last_fed_at = NOW() WHERE user_id = ?",
		feedExp, userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO feed_record (user_id, cost_type, cost_amount) VALUES (?, ?, ?)",
		userID, costType, costAmount); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	state, err := s.State(userID)
	if err != nil {
		return nil, err
	}
	state["fed_cost_type"] = costType
	state["fed_cost_amount"] = costAmount
	return state, nil
}

// WearDress 购买 / 穿戴装扮
func (s *PetService) WearDress(ctx context.Context, userID int64, dressID string) (map[string]interface{}, error) {
	dress, err := s.db.QueryOne("SELECT * FROM pet_dress WHERE id = ?", dressID)
	if err != nil {
		return nil, err
	}
	if dress == nil {
		return nil, response.NotFound("装扮不存在")
	}
	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	// 统一锁域：先锁 user 行（与任务领取/签到/喂食共用同一把锁），避免并发记账余额错乱
	if _, err := tx.ExecContext(ctx, "SELECT id FROM `user` WHERE id = ? FOR UPDATE", userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "INSERT IGNORE INTO pet (user_id) VALUES (?)", userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	var exp int
	pRow := tx.QueryRowContext(ctx, "SELECT exp FROM pet WHERE user_id = ? FOR UPDATE", userID)
	if err := pRow.Scan(&exp); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	level := levelOf(exp)
	// user_dress.dress_id 是 VARCHAR（如 d1~d38），不能扫描进 int64——否则已拥有的装扮会被判为未拥有，
	// 再次切换时重复 INSERT 触发唯一键冲突（409）。
	var ownedID string
	owned := tx.QueryRowContext(ctx,
		"SELECT dress_id FROM user_dress WHERE user_id = ? AND dress_id = ?", userID, dressID).Scan(&ownedID) == nil
	bought := false
	if !owned {
		minLevel := store.ToInt(dress["min_level"])
		if minLevel == 0 {
			minLevel = 1
		}
		if level < minLevel {
			_ = tx.Rollback()
			return nil, response.Invalid("需要 Lv." + itoaInt(minLevel) + " 才能解锁「" + asString(dress["name"]) + "」")
		}
		price := store.ToInt(dress["price"])
		var prev int
		cRow := tx.QueryRowContext(ctx,
			"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE", userID)
		_ = cRow.Scan(&prev)
		if prev < price {
			_ = tx.Rollback()
			return nil, response.Invalid("金币不足：「" + asString(dress["name"]) + "」需要 " +
				itoaInt(price) + " 金币，当前 " + itoaInt(prev) + "，完成任务可赚金币")
		}
		if _, err := tx.ExecContext(ctx,
			"INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, biz_id, balance_after, remark) "+
				"VALUES (?, 2, ?, 3, NULL, ?, ?)",
			userID, price, prev-price, "购买装扮："+asString(dress["name"])); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO user_dress (user_id, dress_id) VALUES (?, ?)", userID, dressID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		bought = true
	}
	if _, err := tx.ExecContext(ctx, "UPDATE pet SET dress_id = ? WHERE user_id = ?", dressID, userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	state, err := s.State(userID)
	if err != nil {
		return nil, err
	}
	state["dress_bought"] = bought
	state["dress_name"] = dress["name"]
	return state, nil
}

// Rename 修改宠物名
func (s *PetService) Rename(userID int64, name string) (map[string]interface{}, error) {
	n := strings.TrimSpace(name)
	if n == "" || len([]rune(n)) > 16 {
		return nil, response.Invalid("宠物名需 1-16 个字符")
	}
	if _, err := s.ensurePet(userID); err != nil {
		return nil, err
	}
	if _, err := s.db.Exec("UPDATE pet SET name = ? WHERE user_id = ?", n, userID); err != nil {
		return nil, err
	}
	return s.State(userID)
}

// Community 宠物广场（真实用户宠物榜）
func (s *PetService) Community(userID int64) (map[string]interface{}, error) {
	totalRow, err := s.db.QueryOne("SELECT COUNT(*) c FROM pet")
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(
		`SELECT p.user_id, p.name, p.exp, p.feed_total, p.dress_id, p.last_fed_at, p.created_at,
                DATEDIFF(CURDATE(), DATE(p.created_at)) + 1 AS lit_days,
                u.nickname, u.avatar, u.avatar_object_key
         FROM pet p JOIN user u ON u.id = p.user_id
         ORDER BY p.feed_total DESC, p.exp DESC, p.user_id ASC
         LIMIT 20`)
	if err != nil {
		return nil, err
	}
	list := make([]map[string]interface{}, 0, len(rows))
	for i, r := range rows {
		mood, fedNever := moodOf(r["last_fed_at"], r["created_at"])
		litDays := store.ToInt(r["lit_days"])
		if litDays < 1 {
			litDays = 1
		}
		list = append(list, map[string]interface{}{
			"rank": i + 1, "user_id": asInt64(r["user_id"]), "pet_name": r["name"],
			"nickname": r["nickname"], "avatar": store.ToInt(r["avatar"]),
			"avatar_object_key": nullIfEmpty(r["avatar_object_key"]),
			"level":             levelOf(store.ToInt(r["exp"])), "feed_total": store.ToInt(r["feed_total"]),
			"lit_days": litDays, "dress_id": nullIfEmpty(r["dress_id"]),
			"mood": mood, "fed_never": fedNever,
			"is_me": asInt64(r["user_id"]) == userID,
		})
	}
	rankingAll := make([]map[string]interface{}, 0)
	for _, x := range list {
		if x["feed_total"].(int) > 0 {
			rankingAll = append(rankingAll, x)
		}
	}
	if len(rankingAll) > 3 {
		rankingAll = rankingAll[:3]
	}
	ranking := make([]map[string]interface{}, 0, len(rankingAll))
	for i, x := range rankingAll {
		item := make(map[string]interface{}, len(x))
		for k, v := range x {
			item[k] = v
		}
		item["rank"] = i + 1
		ranking = append(ranking, item)
	}
	var myRank interface{}
	for _, x := range ranking {
		if x["is_me"] == true {
			myRank = x
		}
	}
	return map[string]interface{}{
		"total": store.ToInt(totalRow["c"]), "list": list, "ranking": ranking, "my_rank": myRank,
	}, nil
}

func itoaInt(n int) string {
	return strconv.Itoa(n)
}
