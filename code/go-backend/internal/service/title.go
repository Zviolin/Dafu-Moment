// Package service · 个人统计与头衔（对应 Node 版 title.service.js）。
package service

import (
	"math"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// TitleService 头衔服务
type TitleService struct {
	db  *store.DB
	cfg *config.Config
}

// NewTitleService 构造
func NewTitleService(db *store.DB, cfg *config.Config) *TitleService {
	return &TitleService{db: db, cfg: cfg}
}

// visitedSpots 去重后的点位数（评价反推 + 打卡映射）
func (s *TitleService) visitedSpots(userID int64) (map[int]bool, error) {
	rows, err := s.db.Query(
		`SELECT DISTINCT canteen_id FROM (
            SELECT st.canteen_id AS canteen_id
              FROM review r
              JOIN dish d ON d.id = r.subject_id
              JOIN station st ON st.id = d.station_id
             WHERE r.user_id = ? AND r.subject_type = 0 AND r.status = 0
            UNION
            SELECT st.canteen_id AS canteen_id
              FROM review r
              JOIN station st ON st.id = r.subject_id
             WHERE r.user_id = ? AND r.subject_type = 1 AND r.status = 0
            UNION
            SELECT r.subject_id AS canteen_id
              FROM review r
             WHERE r.user_id = ? AND r.subject_type = 2 AND r.status = 0
        ) x WHERE canteen_id IS NOT NULL`, userID, userID, userID)
	if err != nil {
		return nil, err
	}
	spots := map[int]bool{}
	for _, r := range rows {
		id := store.ToInt(r["canteen_id"])
		if id > 0 {
			spots[id] = true
		}
	}
	if schema.HasTable(s.db, "check_in") && schema.HasColumn(s.db, "check_in", "location_id") {
		deleted := ""
		if schema.HasColumn(s.db, "check_in", "deleted_at") {
			deleted = " AND deleted_at IS NULL"
		}
		checkins, err := s.db.Query("SELECT DISTINCT location_id FROM check_in WHERE user_id = ?"+deleted, userID)
		if err != nil {
			return nil, err
		}
		for _, r := range checkins {
			id := store.ToInt(r["location_id"])
			if id > 0 {
				spots[id] = true
			}
		}
	}
	return spots, nil
}

// checkInCount 打卡次数（表未落库按 0）
func (s *TitleService) checkInCount(userID int64) (int, error) {
	if !schema.HasTable(s.db, "check_in") {
		return 0, nil
	}
	deleted := ""
	if schema.HasColumn(s.db, "check_in", "deleted_at") {
		deleted = " AND deleted_at IS NULL"
	}
	row, err := s.db.QueryOne("SELECT COUNT(*) c FROM check_in WHERE user_id = ?"+deleted, userID)
	if err != nil || row == nil {
		return 0, err
	}
	return store.ToInt(row["c"]), nil
}

// titleOf 按贡献分计算头衔档位与下一档进度
func (s *TitleService) titleOf(contribution int) map[string]interface{} {
	tiers := s.cfg.Numbers.TitleTiers
	index := 0
	for i, t := range tiers {
		if contribution >= t.Min {
			index = i
		}
	}
	current := tiers[index]
	var next *config.TitleTier
	if index+1 < len(tiers) {
		next = &tiers[index+1]
	}
	progress := 100
	remaining := 0
	var nextName, nextMin interface{}
	if next != nil {
		span := next.Min - current.Min
		p := 0
		if span > 0 {
			p = int(math.Round(float64(contribution-current.Min) / float64(span) * 100))
		}
		if p < 0 {
			p = 0
		}
		if p > 100 {
			p = 100
		}
		progress = p
		remaining = next.Min - contribution
		if remaining < 0 {
			remaining = 0
		}
		nextName = next.Name
		nextMin = next.Min
	}
	return map[string]interface{}{
		"name": current.Name, "level": index + 1, "min": current.Min,
		"next_name": nextName, "next_min": nextMin, "progress": progress,
		"remaining": remaining, "is_max": next == nil,
	}
}

// StatsFor 汇总个人统计与头衔进度
func (s *TitleService) StatsFor(userID int64) (map[string]interface{}, error) {
	reviewRow, err := s.db.QueryOne(
		"SELECT COUNT(*) c, COALESCE(SUM(like_count), 0) likes FROM review WHERE user_id = ? AND status = 0", userID)
	if err != nil {
		return nil, err
	}
	favRow, err := s.db.QueryOne("SELECT COUNT(*) c FROM favorite WHERE user_id = ?", userID)
	if err != nil {
		return nil, err
	}
	checkInCount, err := s.checkInCount(userID)
	if err != nil {
		return nil, err
	}
	spots, err := s.visitedSpots(userID)
	if err != nil {
		return nil, err
	}
	postCount := 0
	if schema.HasTable(s.db, "post") {
		row, err := s.db.QueryOne(
			"SELECT COUNT(*) c FROM post WHERE user_id = ? AND status = 0 AND deleted_at IS NULL", userID)
		if err != nil {
			return nil, err
		}
		if row != nil {
			postCount = store.ToInt(row["c"])
		}
	}

	reviewCount := store.ToInt(reviewRow["c"])
	likeCount := store.ToInt(reviewRow["likes"])
	favoriteCount := store.ToInt(favRow["c"])
	spotCount := len(spots)
	n := s.cfg.Numbers
	contribution := reviewCount*n.ContribReview + likeCount*n.ContribLike +
		favoriteCount*n.ContribFavorite + checkInCount*n.ContribCheckin + spotCount*n.ContribSpot
	return map[string]interface{}{
		"stats": map[string]interface{}{
			"review_count": reviewCount, "like_count": likeCount, "favorite_count": favoriteCount,
			"check_in_count": checkInCount, "post_count": postCount, "spot_count": spotCount,
			"contribution": contribution,
		},
		"title": s.titleOf(contribution),
	}, nil
}

// PublicSummary 公开主页用统计摘要（先校验用户存在）
func (s *TitleService) PublicSummary(userID int64) (map[string]interface{}, error) {
	u, err := s.db.QueryOne("SELECT id FROM `user` WHERE id = ?", userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, response.NotFound("用户不存在")
	}
	return s.StatsFor(userID)
}
