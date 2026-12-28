// Package service · 成长任务（对应 Node 版 task.service.js）。
// 每日任务 / 成长任务的进度、领取与金币流水。
package service

import (
	"context"
	"fmt"
	"strings"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

const (
	taskDaily  = 1
	taskGrowth = 2
)

// TaskService 任务服务
type TaskService struct {
	db  *store.DB
	cfg *config.Config
}

// NewTaskService 构造
func NewTaskService(db *store.DB, cfg *config.Config) *TaskService {
	return &TaskService{db: db, cfg: cfg}
}

func (s *TaskService) tablesReady() bool {
	return schema.HasTable(s.db, "task") && schema.HasTable(s.db, "task_claim")
}

// countRows 单表计数（可选软删除 / 仅今日）
func (s *TaskService) countRows(table string, userID int64, today bool, dateCol string, status *int) (int, error) {
	if !schema.HasTable(s.db, table) {
		return 0, nil
	}
	conds := []string{"user_id = ?"}
	params := []interface{}{userID}
	if schema.HasColumn(s.db, table, "deleted_at") {
		conds = append(conds, "deleted_at IS NULL")
	}
	if status != nil && schema.HasColumn(s.db, table, "status") {
		conds = append(conds, "status = ?")
		params = append(params, *status)
	}
	if today {
		if dateCol == "" {
			dateCol = "created_at"
		}
		if schema.HasColumn(s.db, table, dateCol) {
			conds = append(conds, dateCol+" >= CURDATE() AND "+dateCol+" < CURDATE() + INTERVAL 1 DAY")
		}
	}
	row, err := s.db.QueryOne("SELECT COUNT(*) c FROM `"+table+"` WHERE "+strings.Join(conds, " AND "), params...)
	if err != nil {
		return 0, err
	}
	return store.ToInt(row["c"]), nil
}

// interactionCount 互动数：点过赞 + 动态评论 + 点评回复（与任务文案「点赞/评论/回复任意一次」一致）
func (s *TaskService) interactionCount(userID int64, today bool) (int, error) {
	total, err := s.countRows("review_like", userID, today, "", nil)
	if err != nil {
		return 0, err
	}
	if schema.HasTable(s.db, "post_comment") {
		zero := 0
		n, err := s.countRows("post_comment", userID, today, "", &zero)
		if err != nil {
			return 0, err
		}
		total += n
	}
	if schema.HasTable(s.db, "review_reply") {
		n, err := s.countRows("review_reply", userID, today, "", nil)
		if err != nil {
			return 0, err
		}
		total += n
	}
	return total, nil
}

// shareCount 分享数（以本人发布帖子近似）
func (s *TaskService) shareCount(userID int64, today bool) (int, error) {
	if !schema.HasTable(s.db, "post") {
		return 0, nil
	}
	zero := 0
	return s.countRows("post", userID, today, "", &zero)
}

// ProgressOf 某动作类型的完成度（今日 + 累计）
func (s *TaskService) ProgressOf(userID int64, actionType int) (int, int, error) {
	switch actionType {
	case 1: // 每日签到：统计 user_signin（签到与探店打卡已拆分，探店打卡走 action_type=7）
		if !schema.HasTable(s.db, "user_signin") {
			return 0, 0, nil
		}
		total, err := s.db.QueryOne("SELECT COUNT(*) c FROM user_signin WHERE user_id = ?", userID)
		if err != nil {
			return 0, 0, err
		}
		today, err := s.db.QueryOne(
			"SELECT COUNT(*) c FROM user_signin WHERE user_id = ? AND signin_date = CURDATE()", userID)
		if err != nil {
			return 0, 0, err
		}
		return store.ToInt(today["c"]), store.ToInt(total["c"]), nil
	case 7: // 探店打卡：统计 check_in（食堂/档口/菜品页一键打卡动作）
		if !schema.HasTable(s.db, "check_in") {
			return 0, 0, nil
		}
		deleted := ""
		if schema.HasColumn(s.db, "check_in", "deleted_at") {
			deleted = " AND deleted_at IS NULL"
		}
		total, err := s.db.QueryOne("SELECT COUNT(*) c FROM check_in WHERE user_id = ?"+deleted, userID)
		if err != nil {
			return 0, 0, err
		}
		todayCond := ""
		if schema.HasColumn(s.db, "check_in", "check_in_date") {
			todayCond = " AND check_in_date = CURDATE()"
		} else {
			todayCond = " AND created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY"
		}
		today, err := s.db.QueryOne("SELECT COUNT(*) c FROM check_in WHERE user_id = ?"+deleted+todayCond, userID)
		if err != nil {
			return 0, 0, err
		}
		return store.ToInt(today["c"]), store.ToInt(total["c"]), nil
	case 2: // 点评
		zero := 0
		today, err := s.countRows("review", userID, true, "", &zero)
		if err != nil {
			return 0, 0, err
		}
		total, err := s.countRows("review", userID, false, "", &zero)
		return today, total, err
	case 3: // 喂食
		today, err := s.countRows("feed_record", userID, true, "fed_at", nil)
		if err != nil {
			return 0, 0, err
		}
		total, err := s.countRows("feed_record", userID, false, "", nil)
		return today, total, err
	case 4: // 收藏
		today, err := s.countRows("favorite", userID, true, "", nil)
		if err != nil {
			return 0, 0, err
		}
		total, err := s.countRows("favorite", userID, false, "", nil)
		return today, total, err
	case 5: // 互动
		today, err := s.interactionCount(userID, true)
		if err != nil {
			return 0, 0, err
		}
		total, err := s.interactionCount(userID, false)
		return today, total, err
	case 6: // 分享
		today, err := s.shareCount(userID, true)
		if err != nil {
			return 0, 0, err
		}
		total, err := s.shareCount(userID, false)
		return today, total, err
	}
	return 0, 0, nil
}

// CoinBalance 当前金币余额
func (s *TaskService) CoinBalance(userID int64) (int, error) {
	if !schema.HasTable(s.db, "coin_transaction") {
		return 0, nil
	}
	row, err := s.db.QueryOne(
		"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1", userID)
	if err != nil || row == nil {
		return 0, err
	}
	return store.ToInt(row["balance_after"]), nil
}

// ListTasks 任务列表（每日 / 成长分组）
func (s *TaskService) ListTasks(userID int64) (map[string]interface{}, error) {
	if !s.tablesReady() {
		return map[string]interface{}{
			"available": false, "coin_balance": 0, "daily": []interface{}{}, "growth": []interface{}{},
			"daily_reward_total": 0, "growth_targets": s.cfg.Numbers.GrowthTargets,
		}, nil
	}
	tasks, err := s.db.Query(
		"SELECT id, task_type, name, action_type, reward_coins FROM `task` WHERE enabled = 1 ORDER BY id ASC")
	if err != nil {
		return nil, err
	}
	claims, err := s.db.Query(
		"SELECT task_id, status, (claim_date = CURDATE()) AS is_today FROM task_claim WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}
	todayByTask := map[int]store.Row{}
	claimedEver := map[int]bool{}
	for _, c := range claims {
		if store.ToInt(c["is_today"]) == 1 {
			todayByTask[store.ToInt(c["task_id"])] = c
		}
		if store.ToInt(c["status"]) == 2 {
			claimedEver[store.ToInt(c["task_id"])] = true
		}
	}

	type progress struct{ today, total int }
	progressMap := map[int]progress{}
	for _, t := range tasks {
		at := store.ToInt(t["action_type"])
		if _, ok := progressMap[at]; ok {
			continue
		}
		today, total, err := s.ProgressOf(userID, at)
		if err != nil {
			return nil, err
		}
		progressMap[at] = progress{today, total}
	}

	daily := make([]map[string]interface{}, 0)
	growth := make([]map[string]interface{}, 0)
	dailyRewardTotal := 0
	for _, t := range tasks {
		id := store.ToInt(t["id"])
		actionType := store.ToInt(t["action_type"])
		p := progressMap[actionType]
		reward := store.ToInt(t["reward_coins"])
		row, hasRow := todayByTask[id]
		if store.ToInt(t["task_type"]) == taskDaily {
			done := p.today >= 1
			claimed := false
			if hasRow {
				claimed = store.ToInt(row["status"]) == 2
			}
			status := 0
			if claimed {
				status = 2
			} else if done {
				status = 1
			}
			current := 0
			if done {
				current = 1
			}
			daily = append(daily, map[string]interface{}{
				"id": id, "name": t["name"], "action_type": actionType, "reward_coins": reward,
				"current": current, "target": 1, "status": status, "claimed": claimed,
				"claimable": done && !claimed,
			})
			dailyRewardTotal += reward
		} else {
			target, hasTarget := s.cfg.Numbers.GrowthTargets[actionType]
			current := p.total
			if hasTarget && current > target {
				current = target
			}
			claimed := claimedEver[id]
			status := 0
			if claimed {
				status = 2
			} else if hasTarget && p.total >= target {
				status = 1
			}
			item := map[string]interface{}{
				"id": id, "name": t["name"], "action_type": actionType, "reward_coins": reward,
				"current": current, "status": status, "claimed": claimed,
				"claimable": hasTarget && p.total >= target && !claimed,
			}
			if hasTarget {
				item["target"] = target
			} else {
				item["target"] = nil
			}
			growth = append(growth, item)
		}
	}
	balance, err := s.CoinBalance(userID)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"available": true, "coin_balance": balance, "daily": daily, "growth": growth,
		"daily_reward_total": dailyRewardTotal, "growth_targets": s.cfg.Numbers.GrowthTargets,
	}, nil
}

// ClaimTask 领取任务奖励（单事务）
func (s *TaskService) ClaimTask(ctx context.Context, userID, taskID int64) (map[string]interface{}, error) {
	if !s.tablesReady() || !schema.HasTable(s.db, "coin_transaction") {
		return nil, response.Unavailable("成长任务暂未开放（数据表待建）")
	}
	t, err := s.db.QueryOne(
		"SELECT id, task_type, name, action_type, reward_coins FROM `task` WHERE id = ? AND enabled = 1", taskID)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, response.NotFound("任务不存在或已下架")
	}
	actionType := store.ToInt(t["action_type"])
	_, total, err := s.ProgressOf(userID, actionType)
	if err != nil {
		return nil, err
	}
	isDaily := store.ToInt(t["task_type"]) == taskDaily
	target := 1
	if !isDaily {
		tgt, ok := s.cfg.Numbers.GrowthTargets[actionType]
		if !ok {
			return nil, response.Invalid("该任务未配置成长目标")
		}
		target = tgt
	}
	if total < target {
		shown := total
		if shown > target {
			shown = target
		}
		return nil, response.Invalid(fmt.Sprintf("任务尚未完成（%d/%d）", shown, target))
	}
	if isDaily {
		todayRow, err := s.db.QueryOne(
			"SELECT id, status FROM task_claim WHERE user_id = ? AND task_id = ? AND claim_date = CURDATE()", userID, taskID)
		if err != nil {
			return nil, err
		}
		if todayRow != nil && store.ToInt(todayRow["status"]) == 2 {
			return nil, response.Conflict("今日已领取该任务", nil)
		}
		today, _, err := s.ProgressOf(userID, actionType)
		if err != nil {
			return nil, err
		}
		if today < 1 {
			return nil, response.Invalid("任务尚未完成")
		}
	} else {
		claimed, err := s.db.QueryOne(
			"SELECT id FROM task_claim WHERE user_id = ? AND task_id = ? AND status = 2 LIMIT 1", userID, taskID)
		if err != nil {
			return nil, err
		}
		if claimed != nil {
			return nil, response.Conflict("该成长任务已领取", nil)
		}
	}

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	// 先锁用户行把同一用户的领取串行化：否则并发请求会同时通过前面的非事务预检，
	// 重复写入 task_claim / 多条 coin_transaction，金币被重复发放。
	if _, err := tx.ExecContext(ctx, "SELECT id FROM `user` WHERE id = ? FOR UPDATE", userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	var prev int
	row := tx.QueryRowContext(ctx,
		"SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE", userID)
	_ = row.Scan(&prev)
	balance := prev
	reward := store.ToInt(t["reward_coins"])
	nextBalance := balance + reward

	var claimID int64
	var claimStatus int
	if isDaily {
		// 每日任务按当天 claim_date 复检
		cr := tx.QueryRowContext(ctx,
			"SELECT id, status FROM task_claim WHERE user_id = ? AND task_id = ? AND claim_date = CURDATE()", userID, taskID)
		if cr.Scan(&claimID, &claimStatus) == nil {
			if claimStatus == 2 {
				_ = tx.Rollback()
				return nil, response.Conflict("今日已领取该任务", nil)
			}
			if _, err := tx.ExecContext(ctx,
				"UPDATE task_claim SET status = 2, completed_at = COALESCE(completed_at, NOW()), claimed_at = NOW() WHERE id = ?",
				claimID); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
		} else {
			if _, err := tx.ExecContext(ctx,
				"INSERT INTO task_claim (user_id, task_id, claim_date, status, completed_at, claimed_at) VALUES (?, ?, CURDATE(), 2, NOW(), NOW())",
				userID, taskID); err != nil {
				_ = tx.Rollback()
				if isDuplicateKey(err) {
					return nil, response.Conflict("今日已领取该任务", nil)
				}
				return nil, err
			}
		}
	} else {
		// 成长任务一次性：status=2 不限日期复检（否则跨午夜两个并发请求可各插一行领两次奖励）
		cr := tx.QueryRowContext(ctx,
			"SELECT id FROM task_claim WHERE user_id = ? AND task_id = ? AND status = 2 LIMIT 1", userID, taskID)
		if cr.Scan(&claimID) == nil {
			_ = tx.Rollback()
			return nil, response.Conflict("该成长任务已领取", nil)
		}
		if _, err := tx.ExecContext(ctx,
			"INSERT INTO task_claim (user_id, task_id, claim_date, status, completed_at, claimed_at) VALUES (?, ?, CURDATE(), 2, NOW(), NOW())",
			userID, taskID); err != nil {
			_ = tx.Rollback()
			if isDuplicateKey(err) {
				return nil, response.Conflict("该成长任务已领取", nil)
			}
			return nil, err
		}
	}
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, biz_id, balance_after) VALUES (?, 1, ?, 1, ?, ?)",
		userID, reward, taskID, nextBalance); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"task_id": taskID, "reward_coins": reward, "coin_balance": nextBalance, "claimed": true,
	}, nil
}
