// Package service · 点评服务（与 Node 版 review.service.js 同口径）。
// 发布（DFA 机审分流）/ 修改重评 / 删除 / 投票 / 点赞 / 列表。
package service

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"

	"github.com/dafu-shike/go-backend/internal/pkg/dfa"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/pkg/schema"
	"github.com/dafu-shike/go-backend/internal/store"
)

// ReviewService 点评服务
type ReviewService struct {
	db  *store.DB
	dim *DimensionService
	rdb *store.Redis
	dfa *dfa.Dfa
}

// NewReviewService 构造
func NewReviewService(db *store.DB, dim *DimensionService, rdb *store.Redis, d *dfa.Dfa) *ReviewService {
	return &ReviewService{db: db, dim: dim, rdb: rdb, dfa: d}
}

// ReviewInput 发布/修改入参（已由 handler 规整好类型）
type ReviewInput struct {
	SubjectType     int
	SubjectID       int64
	DimensionScores map[string]interface{}
	Content         string
	IsAnonymous     bool
	Tags            []string
	ImageKeys       []string
}

// AssertSubjectExists 校验被评对象存在且未下架，返回其点位类型
func (s *ReviewService) AssertSubjectExists(subjectType, subjectID int64) (int, error) {
	var row store.Row
	var err error
	switch subjectType {
	case 0:
		row, err = s.db.QueryOne(
			`SELECT c.type FROM dish d
             JOIN station s ON s.id = d.station_id
             JOIN canteen c ON c.id = s.canteen_id
             WHERE d.id = ? AND d.status = 0`, subjectID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("菜品不存在或已下架")
		}
	case 1:
		row, err = s.db.QueryOne(
			`SELECT c.type FROM station s JOIN canteen c ON c.id = s.canteen_id
             WHERE s.id = ? AND s.status < 2`, subjectID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("档口不存在或已下架")
		}
	case 2:
		row, err = s.db.QueryOne("SELECT type FROM canteen WHERE id = ? AND enabled = 1", subjectID)
		if err != nil {
			return 0, err
		}
		if row == nil {
			return 0, response.NotFound("点位不存在或已下架")
		}
	default:
		return 0, response.Invalid("subjectType 不合法")
	}
	return store.ToInt(row["type"]), nil
}

// moderate 机审分流：level1 替换后发布；level2/3 转人工
func (s *ReviewService) moderate(content string) (status int, reason, masked string) {
	res := s.dfa.Scan(content)
	for _, h := range res.Hits {
		if h.Level >= 2 {
			return 1, "包含待人工确认的敏感词，已转入人工审核", res.Masked
		}
	}
	return 0, "", res.Masked
}

// CreateReview 发布评价
func (s *ReviewService) CreateReview(ctx context.Context, userID int64, in ReviewInput) (map[string]interface{}, error) {
	canteenType, err := s.AssertSubjectExists(int64(in.SubjectType), in.SubjectID)
	if err != nil {
		return nil, err
	}
	overall, scores, err := s.dim.ValidateAndScore(canteenType, in.DimensionScores)
	if err != nil {
		return nil, err
	}
	if len(in.ImageKeys) > 0 && !VerifyOwnership(s.rdb, userID, in.ImageKeys) {
		return nil, response.Forbidden("图片校验失败：请在本页面重新上传")
	}
	status, reason, masked := s.moderate(in.Content)
	dimJSON, _ := json.Marshal(scores)

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx,
		`INSERT INTO review
            (user_id, subject_type, subject_id, overall_score, dimension_scores,
             content, is_anonymous, tags, status, status_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		userID, in.SubjectType, in.SubjectID, overall, string(dimJSON),
		masked, boolInt(in.IsAnonymous), strings.Join(in.Tags, ","), status, reason)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	reviewID, _ := res.LastInsertId()
	for _, key := range sliceN(in.ImageKeys, 3) {
		if _, err := tx.ExecContext(ctx, "INSERT INTO review_image (review_id, object_key) VALUES (?, ?)", reviewID, key); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	// 仅已发布参与聚合（不计分原则）
	if status == 0 {
		if err := Recalc(s.db, in.SubjectType, int(in.SubjectID)); err != nil {
			return nil, err
		}
	}
	return map[string]interface{}{"reviewId": reviewID, "status": status, "reason": reason}, nil
}

// UpdateReview 修改重评（覆盖更新 → 前后对象全量重算）
func (s *ReviewService) UpdateReview(ctx context.Context, userID, reviewID int64, in ReviewInput) (map[string]interface{}, error) {
	old, err := s.db.QueryOne("SELECT * FROM review WHERE id = ? AND user_id = ?", reviewID, userID)
	if err != nil {
		return nil, err
	}
	if old == nil {
		return nil, response.NotFound("评价不存在")
	}
	if store.ToInt(old["status"]) == 3 {
		return nil, response.Forbidden("已被驳回的评价不能修改")
	}
	canteenType, err := s.AssertSubjectExists(int64(in.SubjectType), in.SubjectID)
	if err != nil {
		return nil, err
	}
	overall, scores, err := s.dim.ValidateAndScore(canteenType, in.DimensionScores)
	if err != nil {
		return nil, err
	}
	status, reason, masked := s.moderate(in.Content)
	dimJSON, _ := json.Marshal(scores)

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE review SET subject_type = ?, subject_id = ?, overall_score = ?, dimension_scores = ?,
            content = ?, is_anonymous = ?, tags = ?, status = ?, status_reason = ?
         WHERE id = ? AND user_id = ?`,
		in.SubjectType, in.SubjectID, overall, string(dimJSON),
		masked, boolInt(in.IsAnonymous), strings.Join(in.Tags, ","), status, reason, reviewID, userID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM review_image WHERE review_id = ?", reviewID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	for _, key := range sliceN(in.ImageKeys, 3) {
		if _, err := tx.ExecContext(ctx, "INSERT INTO review_image (review_id, object_key) VALUES (?, ?)", reviewID, key); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	oldType, oldID := store.ToInt(old["subject_type"]), store.ToInt(old["subject_id"])
	if err := Recalc(s.db, oldType, oldID); err != nil {
		return nil, err
	}
	if oldType != in.SubjectType || int64(oldID) != in.SubjectID {
		if err := Recalc(s.db, in.SubjectType, int(in.SubjectID)); err != nil {
			return nil, err
		}
	}
	return map[string]interface{}{"status": status, "reason": reason}, nil
}

// DeleteReview 自删评价
func (s *ReviewService) DeleteReview(userID, reviewID int64) error {
	old, err := s.db.QueryOne("SELECT * FROM review WHERE id = ? AND user_id = ?", reviewID, userID)
	if err != nil {
		return err
	}
	if old == nil {
		return response.NotFound("评价不存在")
	}
	if _, err := s.db.Exec("DELETE FROM review_image WHERE review_id = ?", reviewID); err != nil {
		return err
	}
	if _, err := s.db.Exec("DELETE FROM review_reply WHERE review_id = ?", reviewID); err != nil {
		return err
	}
	if _, err := s.db.Exec("DELETE FROM review WHERE id = ?", reviewID); err != nil {
		return err
	}
	return Recalc(s.db, store.ToInt(old["subject_type"]), store.ToInt(old["subject_id"]))
}

// VoteStatus 投票状态（服务端唯一事实源）
func (s *ReviewService) VoteStatus(userID, reviewID int64) (map[string]interface{}, error) {
	if reviewID <= 0 {
		return nil, response.Invalid("评价 ID 不合法")
	}
	ready := schema.HasTable(s.db, "review_vote")
	if !ready {
		return map[string]interface{}{"value": 0, "available": false}, nil
	}
	row, err := s.db.QueryOne("SELECT value FROM review_vote WHERE user_id = ? AND review_id = ?", userID, reviewID)
	if err != nil {
		return nil, err
	}
	value := 0
	if row != nil {
		value = store.ToInt(row["value"])
	}
	return map[string]interface{}{"value": value, "available": true}, nil
}

// Vote 投票（desired 状态语义；旧值→新值对称处理）
func (s *ReviewService) Vote(ctx context.Context, userID, reviewID int64, desired int) (map[string]interface{}, error) {
	if reviewID <= 0 {
		return nil, response.Invalid("评价 ID 不合法")
	}
	if desired != 1 && desired != -1 && desired != 0 {
		return nil, response.Invalid("value 只能是 1 / -1 / 0")
	}
	target, err := s.db.QueryOne("SELECT id, up_count, down_count FROM review WHERE id = ?", reviewID)
	if err != nil {
		return nil, err
	}
	if target == nil {
		return nil, response.NotFound("评价不存在")
	}

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return nil, err
	}
	prev := 0
	row, qerr := tx.QueryContext(ctx, "SELECT value FROM review_vote WHERE user_id = ? AND review_id = ?", userID, reviewID)
	if qerr == nil {
		if row.Next() {
			var v int
			if scanErr := row.Scan(&v); scanErr == nil {
				prev = v
			}
		}
		row.Close()
	}
	if prev != desired {
		if desired == 0 {
			if _, err := tx.ExecContext(ctx, "DELETE FROM review_vote WHERE user_id = ? AND review_id = ?", userID, reviewID); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
		} else {
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO review_vote (user_id, review_id, value) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = NOW()`,
				userID, reviewID, desired); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
		}
		upDelta := b2i(desired == 1) - b2i(prev == 1)
		downDelta := b2i(desired == -1) - b2i(prev == -1)
		if _, err := tx.ExecContext(ctx,
			`UPDATE review SET
                up_count = GREATEST(0, up_count + ?),
                down_count = GREATEST(0, down_count + ?)
             WHERE id = ?`, upDelta, downDelta, reviewID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	upCount, downCount := store.ToInt(target["up_count"]), store.ToInt(target["down_count"])
	row2, qerr2 := tx.QueryContext(ctx, "SELECT up_count, down_count FROM review WHERE id = ?", reviewID)
	if qerr2 == nil {
		if row2.Next() {
			var up, down int
			if scanErr := row2.Scan(&up, &down); scanErr == nil {
				upCount, downCount = up, down
			}
		}
		row2.Close()
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{"value": desired, "upCount": upCount, "downCount": downCount}, nil
}

// ToggleLike 点赞 toggle：未赞 → 赞并 +1；已赞 → 取消并 -1
// 并发安全：同一评价的点赞串行化（行锁），like_count 以 review_like 真实计数回写，
// 避免并发 toggle 把计数改乱或触发唯一键/死锁导致 500。
func (s *ReviewService) ToggleLike(userID, reviewID int64) (map[string]interface{}, error) {
	tx, err := s.db.BeginTx(context.Background())
	if err != nil {
		return nil, err
	}
	var authorID int64
	var likeCount int
	if err := tx.QueryRowContext(context.Background(),
		"SELECT user_id, like_count FROM review WHERE id = ? FOR UPDATE", reviewID).Scan(&authorID, &likeCount); err != nil {
		_ = tx.Rollback()
		return nil, response.NotFound("评价不存在")
	}
	res, err := tx.ExecContext(context.Background(),
		"INSERT IGNORE INTO review_like (user_id, review_id) VALUES (?, ?)", userID, reviewID)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	affected, _ := res.RowsAffected()
	liked := affected > 0
	if !liked {
		if _, err := tx.ExecContext(context.Background(),
			"DELETE FROM review_like WHERE user_id = ? AND review_id = ?", userID, reviewID); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	if err := tx.QueryRowContext(context.Background(),
		"SELECT COUNT(*) FROM review_like WHERE review_id = ?", reviewID).Scan(&likeCount); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if _, err := tx.ExecContext(context.Background(),
		"UPDATE review SET like_count = ? WHERE id = ?", likeCount, reviewID); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if liked && authorID != userID {
		nickname := "有同学"
		if liker, _ := s.db.QueryOne("SELECT nickname FROM `user` WHERE id = ?", userID); liker != nil {
			nickname = asString(liker["nickname"])
		}
		_ = CreateNotification(s.db, authorID, "like", "收到新的点赞",
			nickname+" 赞了你的评价", "review", reviewID)
	}
	return map[string]interface{}{"liked": liked, "likeCount": likeCount}, nil
}

// ListReviews 评价列表（hot = Laplace 平滑排序；dim:<key> = 按适用维度得分排序；匿名脱敏）
func (s *ReviewService) ListReviews(subjectType, subjectID interface{}, sort string, page, pageSize int, viewerID *int64) (map[string]interface{}, error) {
	offset := (page - 1) * pageSize
	scoped := false
	if subjectID != nil {
		switch x := subjectID.(type) {
		case int64:
			scoped = x > 0
		case int:
			scoped = x > 0
		case float64:
			scoped = x > 0
		}
	}
	if subjectID == nil {
		scoped = false
	}

	order := "created_at DESC"
	dimPath := ""
	if strings.HasPrefix(sort, "dim:") {
		key := strings.TrimPrefix(sort, "dim:")
		if !scoped {
			return nil, response.Invalid("按维度排序需指定点评对象")
		}
		st := asInt64(subjectType)
		canteenType, err := s.AssertSubjectExists(st, asInt64(subjectID))
		if err != nil {
			return nil, err
		}
		dims, err := s.dim.ForType(canteenType)
		if err != nil {
			return nil, err
		}
		found := false
		for _, d := range dims {
			if d.Key == key {
				found = true
				break
			}
		}
		if !found {
			return nil, response.Invalid("该维度不适用于当前点评对象")
		}
		order = "CAST(JSON_UNQUOTE(JSON_EXTRACT(r.dimension_scores, ?)) AS DECIMAL(3,1)) DESC, r.created_at DESC"
		dimPath = "$." + key
	} else if sort == "hot" {
		order = "(up_count + 1) / (up_count + down_count + 2) DESC, created_at DESC"
	}

	likedSelect := "0 AS liked"
	params := []interface{}{}
	if viewerID != nil {
		likedSelect = "(SELECT COUNT(*) FROM review_like rl WHERE rl.review_id = r.id AND rl.user_id = ?) AS liked"
		params = append(params, *viewerID)
	}

	scopedCond := ""
	scopeParams := []interface{}{}
	if scoped {
		scopedCond = "r.subject_type = ? AND r.subject_id = ? AND "
		scopeParams = []interface{}{asInt64(subjectType), asInt64(subjectID)}
	}

	totalRow, err := s.db.QueryOne(
		"SELECT COUNT(*) c FROM review WHERE "+strings.Replace(scopedCond, "r.", "", -1)+"status IN (0, 2)",
		scopeParams...)
	if err != nil {
		return nil, err
	}

	query := `SELECT r.id, r.user_id, r.overall_score, r.dimension_scores, r.content, r.is_anonymous,
                r.tags, r.status, r.status_reason, r.up_count, r.down_count, r.like_count, ` + likedSelect + `, r.created_at,
                u.nickname, u.avatar, u.avatar_object_key,
                (SELECT GROUP_CONCAT(object_key) FROM review_image WHERE review_id = r.id AND status = 0) AS images,
                (SELECT CONCAT(rr.user_id, '|', rr.content, '|', rr.created_at, '|', u2.nickname)
                   FROM review_reply rr JOIN user u2 ON u2.id = rr.user_id
                  WHERE rr.review_id = r.id LIMIT 1) AS reply
         FROM review r JOIN user u ON u.id = r.user_id
         WHERE ` + scopedCond + `r.status IN (0, 2)
         ORDER BY ` + order + `
         LIMIT ? OFFSET ?`
	args := append(params, scopeParams...)
	if dimPath != "" {
		args = append(args, dimPath)
	}
	args = append(args, pageSize, offset)

	list, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(list))
	for _, r := range list {
		out = append(out, mapReviewRow(r))
	}
	return map[string]interface{}{"list": out, "total": store.ToInt(totalRow["c"])}, nil
}

// MyReviews 我的评价列表（含待人工/已下架）
func (s *ReviewService) MyReviews(userID int64) ([]map[string]interface{}, error) {
	list, err := s.db.Query(
		`SELECT r.*,
            CASE r.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)
                                WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)
                                ELSE (SELECT name FROM canteen WHERE id = r.subject_id) END AS subject_name,
            (SELECT GROUP_CONCAT(object_key) FROM review_image WHERE review_id = r.id AND status = 0) AS images
         FROM review r WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 200`, userID)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(list))
	for _, r := range list {
		subjectName := asString(r["subject_name"])
		if subjectName == "" {
			subjectName = "已删除对象"
		}
		out = append(out, map[string]interface{}{
			"id": r["id"], "subjectType": r["subject_type"], "subjectId": r["subject_id"],
			"subjectName": subjectName, "overallScore": asFloat(r["overall_score"]),
			"dimensionScores": parseJSONObject(r["dimension_scores"]), "content": r["content"],
			"tags": splitCSV(asString(r["tags"])), "status": r["status"], "statusReason": r["status_reason"],
			"upCount": r["up_count"], "downCount": r["down_count"], "likeCount": store.ToInt(r["like_count"]),
			"createdAt": r["created_at"], "images": splitCSV(asString(r["images"])),
		})
	}
	return out, nil
}

// ListUserReviews 他人主页评价列表（仅已发布，分页）
func (s *ReviewService) ListUserReviews(userID int64, viewerID *int64, page, pageSize int) (map[string]interface{}, error) {
	offset := (page - 1) * pageSize
	likedSelect := "0 AS liked"
	params := []interface{}{}
	if viewerID != nil {
		likedSelect = "(SELECT COUNT(*) FROM review_like rl WHERE rl.review_id = r.id AND rl.user_id = ?) AS liked"
		params = append(params, *viewerID)
	}
	total, err := s.db.QueryOne("SELECT COUNT(*) c FROM review WHERE user_id = ? AND status = 0", userID)
	if err != nil {
		return nil, err
	}
	list, err := s.db.Query(
		`SELECT r.id, r.user_id, r.subject_type, r.subject_id, r.overall_score, r.dimension_scores,
                r.content, r.is_anonymous, r.tags, r.status, r.status_reason,
                r.up_count, r.down_count, r.like_count, `+likedSelect+`, r.created_at,
                u.nickname, u.avatar, u.avatar_object_key,
                CASE r.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)
                                    WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)
                                    ELSE (SELECT name FROM canteen WHERE id = r.subject_id) END AS subject_name,
                (SELECT GROUP_CONCAT(object_key) FROM review_image WHERE review_id = r.id AND status = 0) AS images
         FROM review r JOIN user u ON u.id = r.user_id
         WHERE r.user_id = ? AND r.status = 0
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`,
		append(params, userID, pageSize, offset)...)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(list))
	for _, r := range list {
		out = append(out, mapReviewRow(r))
	}
	return map[string]interface{}{
		"list": out, "total": store.ToInt(total["c"]), "page": page, "size": pageSize,
	}, nil
}

// GetReview 单条评价详情
func (s *ReviewService) GetReview(id int64, viewerID *int64) (map[string]interface{}, error) {
	likedSelect := "0 AS liked"
	params := []interface{}{}
	if viewerID != nil {
		likedSelect = "(SELECT COUNT(*) FROM review_like rl WHERE rl.review_id = r.id AND rl.user_id = ?) AS liked"
		params = append(params, *viewerID)
	}
	r, err := s.db.QueryOne(
		`SELECT r.*, `+likedSelect+`, u.nickname, u.avatar, u.avatar_object_key,
            (SELECT GROUP_CONCAT(object_key) FROM review_image WHERE review_id = r.id AND status = 0) AS images
         FROM review r JOIN user u ON u.id = r.user_id WHERE r.id = ?`,
		append(params, id)...)
	if err != nil {
		return nil, err
	}
	if r == nil {
		return nil, nil
	}
	out := mapReviewRow(r)
	delete(out, "subjectType")
	delete(out, "subjectId")
	delete(out, "subjectName")
	return out, nil
}

// Appeal 申诉（已下架 → 待人工复审）
func (s *ReviewService) Appeal(userID, reviewID int64) (map[string]interface{}, error) {
	row, err := s.db.QueryOne("SELECT id, status, status_reason FROM review WHERE id = ? AND user_id = ?", reviewID, userID)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, response.NotFound("评价不存在")
	}
	if store.ToInt(row["status"]) != 2 {
		return nil, response.Invalid("仅被下架的评价可申诉")
	}
	if _, err := s.db.Exec(
		"UPDATE review SET status = 1, status_reason = '申诉复审中', updated_at = NOW() WHERE id = ?", reviewID); err != nil {
		return nil, err
	}
	return map[string]interface{}{"status": 1, "reason": "申诉复审中"}, nil
}

// mapReviewRow 行 → 前端结构（匿名脱敏；JSON 解析；点赞计数/标记）
func mapReviewRow(r store.Row) map[string]interface{} {
	anonymous := store.ToInt(r["is_anonymous"]) == 1
	var reply interface{}
	if s := asString(r["reply"]); s != "" {
		parts := strings.Split(s, "|")
		if len(parts) >= 4 {
			uid, _ := strconv.ParseInt(parts[0], 10, 64)
			reply = map[string]interface{}{
				"userId": uid, "content": parts[1], "createdAt": parts[2], "nickname": parts[3],
			}
		}
	}
	statusReason := ""
	if store.ToInt(r["status"]) == 2 {
		statusReason = asString(r["status_reason"])
	}

	userID := r["user_id"]
	nickname := asString(r["nickname"])
	avatar := r["avatar"]
	avatarKey := nullIfEmpty(r["avatar_object_key"])
	if anonymous {
		userID = int64(0)
		nickname = "匿名同学"
		avatar = int64(-1)
		avatarKey = nil
	}

	out := map[string]interface{}{
		"id":                r["id"],
		"userId":            userID,
		"nickname":          nickname,
		"avatar":            avatar,
		"avatar_object_key": avatarKey,
		"isAnonymous":       anonymous,
		"overallScore":      asFloat(r["overall_score"]),
		"dimensionScores":   parseJSONObject(r["dimension_scores"]),
		"content":           r["content"],
		"tags":              splitCSV(asString(r["tags"])),
		"status":            r["status"],
		"statusReason":      statusReason,
		"upCount":           r["up_count"],
		"downCount":         r["down_count"],
		"likeCount":         store.ToInt(r["like_count"]),
		"liked":             store.ToInt(r["liked"]) == 1,
		"createdAt":         r["created_at"],
		"images":            splitCSV(asString(r["images"])),
		"reply":             reply,
	}
	if st, ok := r["subject_type"]; ok && st != nil {
		out["subjectType"] = store.ToInt(st)
		out["subjectId"] = store.ToInt(r["subject_id"])
		subjectName := asString(r["subject_name"])
		if subjectName == "" {
			subjectName = "已删除对象"
		}
		out["subjectName"] = subjectName
	}
	return out
}

// splitCSV 逗号拆分（空串 → 空数组），与 Node 的 `s ? s.split(',') : []` 一致
func splitCSV(s string) []string {
	if s == "" {
		return []string{}
	}
	return strings.Split(s, ",")
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func b2i(b bool) int {
	return boolInt(b)
}

func sliceN(list []string, n int) []string {
	if len(list) > n {
		return list[:n]
	}
	return list
}
