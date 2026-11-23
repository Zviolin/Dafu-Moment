// Package handler · 社区动态 / 评论 / 关注。
package handler

import (
	"net/http"
	"strconv"

	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/response"
	"github.com/dafu-shike/go-backend/internal/service"
)

// SocialHandler 社区接口
type SocialHandler struct {
	posts     *service.PostService
	comments  *service.CommentService
	community *service.CommunityService
	follow    *service.FollowService
}

// NewSocialHandler 构造
func NewSocialHandler(posts *service.PostService, comments *service.CommentService, community *service.CommunityService, follow *service.FollowService) *SocialHandler {
	return &SocialHandler{posts: posts, comments: comments, community: community, follow: follow}
}

// Feed GET /api/community/feed
func (h *SocialHandler) Feed(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	mine := q.Get("mine") == "1" || q.Get("mine") == "true"
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 12)
	if size > 30 {
		size = 30
	}
	data, err := h.community.Feed(service.FeedOptions{
		ViewerID: viewerID(r), Sort: q.Get("sort"), Mine: mine, Page: page, Size: size,
	})
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ListPosts GET /api/posts
func (h *SocialHandler) ListPosts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	tab := "recommend"
	if q.Get("tab") == "latest" {
		tab = "latest"
	}
	page := pageInt(q.Get("page"), 1)
	size := pageInt(q.Get("size"), 10)
	if size < 1 {
		size = 1
	}
	if size > 30 {
		size = 30
	}
	data, err := h.posts.ListPosts(tab, page, size, viewerID(r))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// CreatePost POST /api/posts
func (h *SocialHandler) CreatePost(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, err := h.posts.CreatePost(toInt64(u["id"]), b)
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// GetPost GET /api/posts/{id}
func (h *SocialHandler) GetPost(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("动态 ID 不合法"))
		return
	}
	data, serr := h.posts.GetPost(id, viewerID(r))
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// UpdatePost PUT /api/posts/{id}
func (h *SocialHandler) UpdatePost(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("动态 ID 不合法"))
		return
	}
	var b map[string]interface{}
	if err := decodeJSON(r, &b); err != nil {
		b = map[string]interface{}{}
	}
	data, serr := h.posts.UpdatePost(toInt64(u["id"]), id, b)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// LikePost POST /api/posts/{id}/like
func (h *SocialHandler) LikePost(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		response.Fail(w, response.Invalid("动态 ID 不合法"))
		return
	}
	data, serr := h.posts.ToggleLike(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// DeletePost DELETE /api/posts/{id}
func (h *SocialHandler) DeletePost(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.posts.DeletePost(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// ListComments GET /api/posts/{id}/comments 与 /api/reviews/{id}/comments
func (h *SocialHandler) ListComments(parentType int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id <= 0 {
			response.Fail(w, response.Invalid("父对象 ID 不合法"))
			return
		}
		data, serr := h.comments.ListComments(parentType, id, viewerID(r))
		if serr != nil {
			response.Fail(w, serr)
			return
		}
		response.OK(w, data)
	}
}

// CreateComment POST /api/posts/{id}/comments 与 /api/reviews/{id}/comments
func (h *SocialHandler) CreateComment(parentType int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := middleware.FromContext(r.Context())
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id <= 0 {
			response.Fail(w, response.Invalid("父对象 ID 不合法"))
			return
		}
		var b map[string]interface{}
		if derr := decodeJSON(r, &b); derr != nil {
			b = map[string]interface{}{}
		}
		reply := b["replyToCommentId"]
		if reply == nil {
			reply = b["reply_to_comment_id"]
		}
		if reply == "" {
			reply = nil
		}
		data, serr := h.comments.CreateComment(toInt64(u["id"]), parentType, id, strOrEmpty(b["content"]), reply)
		if serr != nil {
			response.Fail(w, serr)
			return
		}
		response.OK(w, data)
	}
}

// DeleteComment DELETE /api/comments/{id}
func (h *SocialHandler) DeleteComment(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		id = 0
	}
	data, serr := h.comments.DeleteComment(toInt64(u["id"]), id)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// ListFollows GET /api/me/follows
func (h *SocialHandler) ListFollows(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	data, err := h.follow.ListMine(toInt64(u["id"]))
	if err != nil {
		response.Fail(w, err)
		return
	}
	response.OK(w, data)
}

// ListUserFollows GET /api/users/{id}/follows
// 查看任意用户的关注 / 粉丝；游客可看，登录时附带 viewer_followed。
func (h *SocialHandler) ListUserFollows(w http.ResponseWriter, r *http.Request) {
	tid, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || tid <= 0 {
		response.Fail(w, response.Invalid("用户 ID 不合法"))
		return
	}
	data, serr := h.follow.ListForUser(viewerID(r), tid)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// FollowStatus GET /api/users/{id}/follow-status
func (h *SocialHandler) FollowStatus(w http.ResponseWriter, r *http.Request) {
	u := middleware.FromContext(r.Context())
	tid, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		tid = 0
	}
	data, serr := h.follow.FollowStatus(toInt64(u["id"]), tid)
	if serr != nil {
		response.Fail(w, serr)
		return
	}
	response.OK(w, data)
}

// Follow 关注 / 取关
func (h *SocialHandler) Follow(action string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := middleware.FromContext(r.Context())
		tid, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			tid = 0
		}
		var data map[string]interface{}
		var serr error
		if action == "unfollow" {
			data, serr = h.follow.Unfollow(toInt64(u["id"]), tid)
		} else {
			data, serr = h.follow.Follow(toInt64(u["id"]), tid)
		}
		if serr != nil {
			response.Fail(w, serr)
			return
		}
		response.OK(w, data)
	}
}
