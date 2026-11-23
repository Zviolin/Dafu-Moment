// Package service · 聚合摘要 review_summary 全量重算（与 Node 版 aggregation.service.js 一致）。
// 口径：对已发布评价做普通平均，无加权无衰减；overall_score 写入时已按维度权重算好。
package service

import (
	"encoding/json"
	"math"

	"github.com/dafu-shike/go-backend/internal/store"
)

// Recalc 重算某对象的聚合摘要（评价发布/修改/删除/审核处置后调用）
func Recalc(db *store.DB, subjectType, subjectID int) error {
	rows, err := db.Query(
		`SELECT overall_score, dimension_scores FROM review
         WHERE subject_type = ? AND subject_id = ? AND status = 0`,
		subjectType, subjectID)
	if err != nil {
		return err
	}

	count := len(rows)
	sum := 0.0
	hist := map[int]int{1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
	dimSums := map[string]float64{}
	for _, r := range rows {
		score := asFloat(r["overall_score"])
		sum += score
		bucket := int(math.Round(score))
		if bucket < 1 {
			bucket = 1
		}
		if bucket > 5 {
			bucket = 5
		}
		hist[bucket]++
		for k, v := range parseJSONObject(r["dimension_scores"]) {
			dimSums[k] += asFloat(v)
		}
	}
	avg := 0.0
	sumScore := 0.0
	if count > 0 {
		avg = math.Round(sum/float64(count)*100) / 100
		sumScore = math.Round(sum*100) / 100
	}
	dimJSON, _ := json.Marshal(dimSums)

	_, err = db.Exec(
		`INSERT INTO review_summary
            (subject_type, subject_id, review_count, sum_score, rating_avg, dim_sums,
             hist_1, hist_2, hist_3, hist_4, hist_5, recalc_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
            review_count = VALUES(review_count), sum_score = VALUES(sum_score),
            rating_avg = VALUES(rating_avg), dim_sums = VALUES(dim_sums),
            hist_1 = VALUES(hist_1), hist_2 = VALUES(hist_2), hist_3 = VALUES(hist_3),
            hist_4 = VALUES(hist_4), hist_5 = VALUES(hist_5), recalc_at = NOW()`,
		subjectType, subjectID, count, sumScore, avg, string(dimJSON),
		hist[1], hist[2], hist[3], hist[4], hist[5])
	return err
}

// RecalcAll 全量兜底重算（启动兜底 / 每日任务 / 运维维护用）
func RecalcAll(db *store.DB) (int, error) {
	rows, err := db.Query("SELECT DISTINCT subject_type, subject_id FROM review")
	if err != nil {
		return 0, err
	}
	for _, r := range rows {
		if err := Recalc(db, store.ToInt(r["subject_type"]), store.ToInt(r["subject_id"])); err != nil {
			return 0, err
		}
	}
	return len(rows), nil
}

// parseJSONObject 兼容 JSON 字符串与已解析对象（与 Node 的 typeof === 'string' 分支一致）
func parseJSONObject(v interface{}) map[string]interface{} {
	var out map[string]interface{}
	switch x := v.(type) {
	case string:
		if err := json.Unmarshal([]byte(x), &out); err != nil || out == nil {
			return map[string]interface{}{}
		}
	case []byte:
		if err := json.Unmarshal(x, &out); err != nil || out == nil {
			return map[string]interface{}{}
		}
	case map[string]interface{}:
		return x
	default:
		return map[string]interface{}{}
	}
	return out
}
