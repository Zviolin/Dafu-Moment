// Package retrieval applies hard constraints before recommendation.
package retrieval

import (
	"context"
	"strings"

	"github.com/dafu-shike/go-backend/internal/ai/intent"
	"github.com/dafu-shike/go-backend/internal/store"
)

type Reader interface {
	RowsContext(context.Context, string, ...interface{}) ([]store.Row, error)
}

func Search(ctx context.Context, db Reader, limit int, conds intent.AIConditions) ([]store.Row, []store.Row, error) {
	dishes, err := Dishes(ctx, db, limit, conds)
	if err != nil || len(dishes) > 0 {
		return dishes, nil, err
	}
	stations, err := Stations(ctx, db, 3, conds)
	return dishes, stations, err
}

func Dishes(ctx context.Context, db Reader, limit int, conds intent.AIConditions) ([]store.Row, error) {
	where := []string{"d.status = 0", "s.status < 2", "c.enabled = 1", "sm.review_count > 0"}
	params := []interface{}{}
	if len(conds.Allowed) > 0 {
		where = append(where, "d.id IN ("+strings.TrimSuffix(strings.Repeat("?,", len(conds.Allowed)), ",")+")")
		for _, id := range conds.Allowed {
			params = append(params, id)
		}
	}
	if conds.DishID > 0 {
		where = append(where, "d.id=?")
		params = append(params, conds.DishID)
	}
	if conds.Exclude > 0 {
		where = append(where, "d.id<>?")
		params = append(params, conds.Exclude)
	}
	if len(conds.ExcludeIDs) > 0 {
		where = append(where, "d.id NOT IN ("+strings.TrimSuffix(strings.Repeat("?,", len(conds.ExcludeIDs)), ",")+")")
		for _, id := range conds.ExcludeIDs {
			params = append(params, id)
		}
	}
	if conds.CheaperThan > 0 {
		where = append(where, "d.price < (SELECT price FROM dish WHERE id=? AND status=0)")
		params = append(params, conds.CheaperThan)
	}

	if conds.PriceMin != nil {
		where = append(where, "d.price >= ?")
		params = append(params, *conds.PriceMin)
	}
	if conds.PriceMax != nil {
		where = append(where, "d.price <= ?")
		params = append(params, *conds.PriceMax)
	}
	if conds.Keyword != "" {
		where = append(where, "(d.name LIKE ? OR s.name LIKE ? OR s.category LIKE ? OR d.taste_tags LIKE ? OR EXISTS (SELECT 1 FROM review rv WHERE rv.status=0 AND rv.subject_type=0 AND rv.subject_id=d.id AND rv.content LIKE ?))")
		like := "%" + conds.Keyword + "%"
		params = append(params, like, like, like, like, like)
	}
	for _, t := range conds.Taboo {
		where = append(where, `FIND_IN_SET(?, REPLACE(REPLACE(d.taboo_tags, " ", ""), "，", ",")) > 0`)
		params = append(params, t)
	}
	for _, group := range conds.Taste {
		// 口味筛选：组内任一标签命中即可（组间 AND）
		ors := make([]string, 0, len(group))
		for _, tag := range group {
			ors = append(ors, `FIND_IN_SET(?, REPLACE(REPLACE(d.taste_tags, " ", ""), "，", ",")) > 0`)
			params = append(params, tag)
		}
		if len(ors) > 0 {
			where = append(where, "("+strings.Join(ors, " OR ")+")")
		}
	}
	if conds.Mild {
		where = append(where, "d.taste_tags LIKE ? AND d.taste_tags NOT LIKE ? AND d.name NOT LIKE ?")
		params = append(params, "%清淡%", "%辣%", "%辣%")
	}
	if conds.RatingMin > 0 {
		where = append(where, "sm.rating_avg >= ?")
		params = append(params, conds.RatingMin)
	}
	if conds.WantDelivery {
		where = append(where, "c.type > 0")
	}
	// 候选池放大 4 倍后打散（同分随机 + 跨档口去重），避免每次提问都固定命中同几道菜
	poolSize := limit * 4
	if poolSize < 24 {
		poolSize = 24
	}
	dishes, err := db.RowsContext(ctx,
		`SELECT d.id, d.name, d.price, d.taste_tags, d.taboo_tags, s.id AS station_id, s.name AS station_name,
                c.id AS canteen_id, c.name AS canteen_name, c.type, c.avg_price,
                sm.rating_avg, sm.review_count
         FROM dish d
         JOIN station s ON s.id = d.station_id
         JOIN canteen c ON c.id = s.canteen_id
         JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE `+strings.Join(where, " AND ")+`
         ORDER BY sm.rating_avg DESC, sm.review_count DESC, RAND()
         LIMIT ?`, append(params, poolSize)...)
	if err != nil {
		return nil, err
	}
	// Keep the highest-ranked dish per station, preserving SQL order.
	seen := map[int]bool{}
	unique := dishes[:0]
	for _, dish := range dishes {
		id := store.ToInt(dish["station_id"])
		if !seen[id] {
			seen[id] = true
			unique = append(unique, dish)
		}
	}
	dishes = unique
	if len(dishes) > limit {
		dishes = dishes[:limit]
	}
	return dishes, nil
}

func Stations(ctx context.Context, db Reader, limit int, c intent.AIConditions) ([]store.Row, error) {
	// A station alone cannot prove a price, taste or dietary constraint.
	if len(c.Allowed) > 0 || c.PriceMin != nil || c.PriceMax != nil || len(c.Taboo) > 0 || len(c.Taste) > 0 || c.Mild || c.RatingMin > 0 || c.WantDelivery || c.Keyword != "" || c.DishID > 0 || c.CheaperThan > 0 || c.Exclude > 0 || len(c.ExcludeIDs) > 0 {
		return nil, nil
	}
	return db.RowsContext(ctx,
		`SELECT s.id, s.name, s.category, c.id AS canteen_id, c.name AS canteen_name, c.type,
                    sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND c.enabled = 1 AND sm.review_count > 0
             ORDER BY sm.rating_avg DESC, sm.review_count DESC, RAND() LIMIT ?`, limit)
}
