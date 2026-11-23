// Package handler · 成长任务 / 个人主页。
package handler

import (
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

// TaskHandler 任务接口
type TaskHandler struct {
	svc *service.TaskService
}

// NewTaskHandler 构造
func NewTaskHandler(svc *service.TaskService) *TaskHandler {
	return &TaskHandler{svc: svc}
}

// List GET /api/me/tasks
func (h *TaskHandler) List(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.svc.ListTasks(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// Claim POST /api/tasks/{id}/claim
func (h *TaskHandler) Claim(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("任务 ID 不合法"))
		return
	}
	data, serr := h.svc.ClaimTask(r.Context(), toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// ProfileHandler 个人主页
type ProfileHandler struct {
	db      *store.DB
	reviews *service.ReviewService
	checkin *service.CheckinService
	posts   *service.PostService
	title   *service.TitleService
	follow  *service.FollowService
}

// NewProfileHandler 构造
func NewProfileHandler(db *store.DB, reviews *service.ReviewService, checkin *service.CheckinService, posts *service.PostService, title *service.TitleService, follow *service.FollowService) *ProfileHandler {
	return &ProfileHandler{db: db, reviews: reviews, checkin: checkin, posts: posts, title: title, follow: follow}
}

// MeStats GET /api/me/stats
func (h *ProfileHandler) MeStats(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.title.StatsFor(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// UserStats GET /api/users/{id}/stats
func (h *ProfileHandler) UserStats(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("用户 ID 不合法"))
		return
	}
	data, serr := h.title.PublicSummary(id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Get GET /api/users/{id}/profile
func (h *ProfileHandler) Get(w http.ResponseWriter, r *http.Request) {
	uid, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || uid <= 0 {
		response.Fail(w, response.Invalid("用户 ID 不合法"))
		return
	}
	q := r.URL.Query()
	tab := q.Get("tab")
	if tab != "reviews" && tab != "checkins" && tab != "posts" {
		tab = "reviews"
	}
	page := pageInt(q.Get("page"), 1)
	u, err := h.db.QueryOne(
		"SELECT id, nickname, avatar, avatar_object_key, fzu_verified, created_at FROM `user` WHERE id = ?", uid)
	if err != nil {
		response.Fail(w, err)
		return
	}
	if u == nil {
		response.Fail(w, response.NotFound("用户不存在"))
		return
	}
	viewer := viewerID(r)
	isSelf := viewer != nil && *viewer == uid

	privacy := service.GetPrivacy(h.db, uid)
	visibility := map[string]interface{}{
		"show_reviews":  store.ToInt(privacy["show_reviews"]) == 1,
		"show_checkins": store.ToInt(privacy["show_checkins"]) == 1,
		"show_posts":    store.ToInt(privacy["show_posts"]) == 1,
		"is_self":       isSelf,
	}
	visible := func(key string) bool {
		return isSelf || visibility[key] == true
	}

	reviews := map[string]interface{}{"list": []interface{}{}, "total": 0, "page": page, "size": 10}
	checkins := map[string]interface{}{"list": []interface{}{}, "total": 0, "page": page, "size": 10}
	posts := map[string]interface{}{"list": []interface{}{}, "total": 0, "page": page, "size": 10}
	if tab == "reviews" && visible("show_reviews") {
		data, err := h.reviews.ListUserReviews(uid, viewer, page, 10)
		if err != nil {
			response.Fail(w, err)
			return
		}
		reviews = data
	} else if tab == "checkins" && visible("show_checkins") {
		data, err := h.checkin.ListUser(uid, viewer, page, 10)
		if err != nil {
			response.Fail(w, err)
			return
		}
		checkins = data
	} else if tab == "posts" && visible("show_posts") {
		data, err := h.posts.ListUserPosts(uid, viewer, page, 10)
		if err != nil {
			response.Fail(w, err)
			return
		}
		posts = data
	}

	statBlock, err := h.title.PublicSummary(uid)
	if err != nil {
		response.Fail(w, err)
		return
	}
	relation, err := h.follow.Counts(uid, viewer)
	if err != nil {
		response.Fail(w, err)
		return
	}
	stats := statBlock["stats"].(map[string]interface{})
	postCount := stats["post_count"].(int)
	if !isSelf {
		row, err := h.db.QueryOne(
			`SELECT COUNT(*) n FROM post
             WHERE user_id = ? AND status = 0 AND deleted_at IS NULL AND visibility = 1`, uid)
		if err != nil {
			response.Fail(w, err)
			return
		}
		if row != nil {
			postCount = store.ToInt(row["n"])
		}
	}
	counts := map[string]interface{}{
		"reviews": 0, "checkins": 0, "posts": 0,
	}
	if visible("show_reviews") {
		counts["reviews"] = stats["review_count"]
	}
	if visible("show_checkins") {
		counts["checkins"] = stats["check_in_count"]
	}
	if visible("show_posts") {
		counts["posts"] = postCount
	}
	hiddenKey := "show_reviews"
	if tab == "checkins" {
		hiddenKey = "show_checkins"
	} else if tab == "posts" {
		hiddenKey = "show_posts"
	}

	response.OK(w, map[string]interface{}{
		"user": map[string]interface{}{
			"id": u["id"], "nickname": u["nickname"], "avatar": u["avatar"],
			"avatarObjectKey": nilIfEmpty(u["avatar_object_key"]),
			"fzuVerified":     store.ToInt(u["fzu_verified"]) == 1, "createdAt": u["created_at"],
		},
		"stats":      stats,
		"title":      statBlock["title"],
		"follow":     relation,
		"visibility": visibility,
		"counts":     counts,
		"tab":        tab,
		"hidden":     !visible(hiddenKey),
		"reviews":    reviews,
		"checkins":   checkins,
		"posts":      posts,
	})
}

// nilIfEmpty 空串转 null（与 Node 的 `x || null` 对齐）
func nilIfEmpty(v interface{}) interface{} {
	if s, ok := v.(string); ok && s == "" {
		return nil
	}
	return v
}
