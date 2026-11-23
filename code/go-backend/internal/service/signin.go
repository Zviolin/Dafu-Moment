// Package service · 每日签到（对应 Node 版 signin.service.js）。
// 一人一天一条；7 天周期第 1-6 天 10 金币、第 7 天 50；联动金币流水与宠物投喂道具。
package service

import (
	"context"

	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	cycleDays   = 7
	dailyReward = 10
	cycleReward = 50
)

// SigninService 签到服务
type SigninService struct {
	db *store.DB
}

// NewSigninService 构造
func NewSigninService(db *store.DB) *SigninService {
	return &SigninService{db: db}
}

// ensureTable 表缺失时兜底建表
func (s *SigninService) ensureTable() error {
	if schema.HasTable(s.db, "user_signin") {
		return nil
	}
	_, err := s.db.Exec("CREATE TABLE IF NOT EXISTS `user_signin` (" +
		"`id` BIGINT PRIMARY KEY AUTO_INCREMENT," +
		"`user_id` BIGINT NOT NULL," +
		"`signin_date` DATE NOT NULL," +
		"`streak` INT NOT NULL DEFAULT 1," +
		"`reward_coins` INT NOT NULL DEFAULT 0," +
		"`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP," +
		"UNIQUE KEY `uk_signin_user_date` (`user_id`, `signin_date`)," +
		"KEY `idx_signin_user` (`user_id`, `signin_date`)" +
		") ENGINE = InnoDB DEFAULT CHARSET = utf8mb4")
	return err
}

func rewardOf(day int) int {
	if day == cycleDays {
		return cycleReward
	}
	return dailyReward
}

func (s *SigninService) coinBalance(userID int64) int {
	if !schema.HasTable(s.db, "coin_transaction") {
		return 0
	}
	row, err := s.db.QueryOne(
		"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1", userID)
	if err != nil || row == nil {
		return 0
	}
	return store.ToInt(row["balance_after"])
}

// Status 签到状态
func (s *SigninService) Status(userID int64) (map[string]interface{}, error) {
	if err := s.ensureTable(); err != nil {
		return nil, err
	}
	today := todayStr()
	yesterday := prevDay(today)
	todayRow, err := s.db.QueryOne(
		"SELECT id, streak, reward_coins FROM user_signin WHERE user_id = ? AND signin_date = ?", userID, today)
	if err != nil {
		return nil, err
	}
	yRow, err := s.db.QueryOne(
		"SELECT streak FROM user_signin WHERE user_id = ? AND signin_date = ?", userID, yesterday)
	if err != nil {
		return nil, err
	}
	totalRow, err := s.db.QueryOne("SELECT COUNT(*) n FROM user_signin WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}

	signedToday := todayRow != nil
	streak := 0
	if signedToday {
		streak = store.ToInt(todayRow["streak"])
		if streak == 0 {
			streak = 1
		}
	} else if yRow != nil {
		streak = store.ToInt(yRow["streak"])
	}
	var cycleDay int
	if signedToday {
		cycleDay = ((streak-1)%cycleDays+cycleDays)%cycleDays + 1
	} else {
		cycleDay = streak%cycleDays + 1
	}
	cycle := make([]map[string]interface{}, 0, cycleDays)
	for i := 1; i <= cycleDays; i++ {
		state := "future"
		if signedToday {
			if i <= cycleDay {
				state = "signed"
			}
		} else {
			if i < cycleDay {
				state = "signed"
			} else if i == cycleDay {
				state = "today"
			}
		}
		cycle = append(cycle, map[string]interface{}{"day": i, "reward": rewardOf(i), "state": state})
	}
	todayReward := rewardOf(cycleDay)
	if signedToday {
		todayReward = store.ToInt(todayRow["reward_coins"])
	}
	return map[string]interface{}{
		"signed_today": signedToday,
		"streak":       streak,
		"cycle_day":    cycleDay,
		"today_reward": todayReward,
		"cycle":        cycle,
		"total_days":   store.ToInt(totalRow["n"]),
		"coin_balance": s.coinBalance(userID),
	}, nil
}

// Sign 今日签到（事务：签到 + 金币流水 + 宠物道具）
func (s *SigninService) Sign(ctx context.Context, userID int64) (map[string]interface{}, error) {
	if err := s.ensureTable(); err != nil {
		return nil, err
	}
	today := todayStr()
	yesterday := prevDay(today)

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	// 行锁用户，避免并发签到重复计算连续天数
	if _, err := tx.ExecContext(ctx, "SELECT id FROM `user` WHERE id = ? FOR UPDATE", userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	var existsID int64
	row := tx.QueryRowContext(ctx,
		"SELECT id FROM user_signin WHERE user_id = ? AND signin_date = ?", userID, today)
	if err := row.Scan(&existsID); err == nil {
		_ = tx.Rollback()
		return nil, response.Conflict("今天已经签到过了", nil)
	}

	streak := 1
	var yStreak int
	yRow := tx.QueryRowContext(ctx,
		"SELECT streak FROM user_signin WHERE user_id = ? AND signin_date = ?", userID, yesterday)
	if err := yRow.Scan(&yStreak); err == nil && yStreak > 0 {
		streak = yStreak + 1
	}
	cycleDay := (streak-1)%cycleDays + 1
	reward := rewardOf(cycleDay)
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO user_signin (user_id, signin_date, streak, reward_coins) VALUES (?, ?, ?, ?)",
		userID, today, streak, reward); err != nil {
		_ = tx.Rollback()
		if isDuplicateKey(err) {
			return nil, response.Conflict("今天已经签到过了", nil)
		}
		return nil, err
	}

	balance := 0
	if schema.HasTable(s.db, "coin_transaction") {
		var prev int
		cRow := tx.QueryRowContext(ctx,
			"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE", userID)
		if err := cRow.Scan(&prev); err == nil {
			balance = prev
		}
		next := balance + reward
		if _, err := tx.ExecContext(ctx,
			"INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, biz_id, balance_after, remark) "+
				"VALUES (?, 1, ?, 9, NULL, ?, '每日签到')", userID, reward, next); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		balance = next
	}

	petProps := 0
	if schema.HasTable(s.db, "pet") {
		if _, err := tx.ExecContext(ctx,
			"INSERT INTO pet (user_id, props) VALUES (?, 1) ON DUPLICATE KEY UPDATE props = props + 1", userID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		var props int
		pRow := tx.QueryRowContext(ctx, "SELECT props FROM pet WHERE user_id = ?", userID)
		if err := pRow.Scan(&props); err == nil {
			petProps = props
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"signed": true, "signin_date": today, "streak": streak, "cycle_day": cycleDay,
		"reward_coins": reward, "coin_balance": balance, "pet_props": petProps,
	}, nil
}
