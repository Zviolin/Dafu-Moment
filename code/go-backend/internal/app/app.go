// Package app 应用装配：中间件、路由注册、健康检查。
package app

import (
	"log"
	"net/http"
	"time"

	"github.com/dafu-shike/go-backend/internal/config"
	"github.com/dafu-shike/go-backend/internal/handler"
	"github.com/dafu-shike/go-backend/internal/middleware"
	"github.com/dafu-shike/go-backend/internal/pkg/captcha"
	"github.com/dafu-shike/go-backend/internal/pkg/dfa"
	"github.com/dafu-shike/go-backend/internal/service"
	"github.com/dafu-shike/go-backend/internal/store"
)

// App 应用
type App struct {
	cfg   *config.Config
	db    *store.DB
	rdb   *store.Redis
	minio *store.MinIO
}

// New 构造应用（注入配置、数据库连接池、Redis 与 MinIO）
func New(cfg *config.Config, db *store.DB, rdb *store.Redis, m *store.MinIO) *App {
	return &App{cfg: cfg, db: db, rdb: rdb, minio: m}
}

// Router 装配路由
func (a *App) Router() http.Handler {
	mux := http.NewServeMux()

	dimSvc := service.NewDimensionService(a.db)
	contentSvc := service.NewContentService(a.db, dimSvc)
	h := handler.NewContentHandler(contentSvc)

	authSvc := service.NewAuthService(a.db, a.cfg)
	capSvc := captcha.New(a.rdb)
	ah := handler.NewAuthHandler(authSvc, capSvc, a.cfg)

	// 机审词库（启动加载；管理员维护敏感词后需重建）
	dfaSvc := dfa.New()
	if err := dfaSvc.LoadFromDB(a.db); err != nil {
		log.Printf("[boot] 敏感词库加载失败（机审降级为空库）: %v", err)
	}
	reviewSvc := service.NewReviewService(a.db, dimSvc, a.rdb, dfaSvc)
	rh := handler.NewReviewHandler(reviewSvc)
	userDataSvc := service.NewUserDataService(a.db, a.cfg)
	uh := handler.NewUserDataHandler(userDataSvc, a.db)
	checkinSvc := service.NewCheckinService(a.db, a.cfg)
	signinSvc := service.NewSigninService(a.db)
	ch := handler.NewCheckinHandler(checkinSvc, signinSvc)
	journalSvc := service.NewJournalService(a.db, a.minio, a.cfg)
	jh := handler.NewJournalHandler(journalSvc)
	mediaSvc := service.NewMediaService(a.db, a.rdb, a.minio, a.cfg)
	stickerSvc := service.NewStickerService(a.db, a.minio, a.cfg)
	uph := handler.NewUploadHandler(mediaSvc, stickerSvc, journalSvc, a.cfg.Numbers.UploadMaxBytes)
	postSvc := service.NewPostService(a.db)
	commentSvc := service.NewCommentService(a.db, dfaSvc)
	followSvc := service.NewFollowService(a.db)
	communitySvc := service.NewCommunityService(a.db, followSvc)
	sh := handler.NewSocialHandler(postSvc, commentSvc, communitySvc, followSvc)
	taskSvc := service.NewTaskService(a.db, a.cfg)
	th := handler.NewTaskHandler(taskSvc)
	titleSvc := service.NewTitleService(a.db, a.cfg)
	ph := handler.NewProfileHandler(a.db, reviewSvc, checkinSvc, postSvc, titleSvc, followSvc)
	draftSvc := service.NewDraftService(a.db, a.cfg)
	dh := handler.NewDraftHandler(draftSvc)
	tasteSvc := service.NewTasteService(a.db, a.cfg.Numbers.TasteMinSamples, a.cfg.Numbers.TasteMaxSamples)
	tah := handler.NewTasteHandler(tasteSvc)
	aiSvc := service.NewAIService(a.db, a.cfg)
	aih := handler.NewAIHandler(aiSvc)
	petSvc := service.NewPetService(a.db)
	peth := handler.NewPetHandler(petSvc)

	// 启动兜底：聚合摘要全量重算（与 Node 的 jobs 启动兜底同口径）
	go func() {
		if n, err := service.RecalcAll(a.db); err != nil {
			log.Printf("[boot] 聚合全量重算失败: %v", err)
		} else {
			log.Printf("[boot] 聚合全量重算完成：%d 个对象", n)
		}
	}()

	// 健康检查
	mux.HandleFunc("GET /api/health", h.Health)

	// 认证（限流与 Node 版同口径：captcha 30/分，register 5/时，login 10/10分，sso 10/10分）
	mux.HandleFunc("GET /api/auth/captcha", middleware.RateLimit(a.rdb, "captcha", 30, 60)(ah.Captcha))
	mux.HandleFunc("POST /api/auth/register", middleware.RateLimit(a.rdb, "register", 5, 3600)(ah.Register))
	mux.HandleFunc("POST /api/auth/login", middleware.RateLimit(a.rdb, "login", 10, 600)(ah.Login))
	mux.HandleFunc("GET /api/auth/fzu/cas/mode", ah.FZUCASMode)
	mux.HandleFunc("GET /api/auth/fzu/cas/login", ah.FZUCASLogin)
	mux.HandleFunc("POST /api/auth/fzu/sso", middleware.RateLimit(a.rdb, "fzu_sso", 10, 600)(ah.FZUSSO))

	// 需要登录态
	write := middleware.WriteRequired(a.db, a.cfg)
	authReq := middleware.AuthRequired(a.db, a.cfg)
	mux.HandleFunc("GET /api/auth/me", write(ah.Me))
	mux.HandleFunc("POST /api/auth/fzu/bind", write(ah.FZUBind))
	mux.HandleFunc("DELETE /api/auth/fzu/bind", write(ah.FZUUnbind))

	// 点评（读：可选登录；写：登录 + 频控）
	rlReview := middleware.RateLimit(a.rdb, "review", a.cfg.Numbers.ReviewPerH, 3600)
	rlVote := middleware.RateLimit(a.rdb, "vote", a.cfg.Numbers.VotePerH, 3600)
	mux.HandleFunc("GET /api/reviews/{id}/vote-status", authReq(rh.VoteStatus))
	mux.HandleFunc("GET /api/reviews/{id}", middleware.AuthOptional(a.db, a.cfg)(rh.Detail))
	mux.HandleFunc("GET /api/reviews", middleware.AuthOptional(a.db, a.cfg)(rh.List))
	mux.HandleFunc("POST /api/reviews", write(rlReview(rh.Create)))
	mux.HandleFunc("PUT /api/reviews/{id}", write(rlReview(rh.Update)))
	mux.HandleFunc("DELETE /api/reviews/{id}", write(rh.Delete))
	mux.HandleFunc("POST /api/reviews/{id}/vote", write(rlVote(rh.Vote)))
	mux.HandleFunc("POST /api/reviews/{id}/like", write(rlVote(rh.Like)))
	mux.HandleFunc("POST /api/reviews/{id}/appeal", write(rh.Appeal))
	mux.HandleFunc("GET /api/points/{id}/reviews", middleware.AuthOptional(a.db, a.cfg)(rh.PointReviews))

	// 收藏 / 分组 / 点位提交 / 举报 / 隐私
	mux.HandleFunc("POST /api/favorites", write(uh.SetFavorite))
	mux.HandleFunc("GET /api/favorites/status", authReq(uh.Status))
	mux.HandleFunc("DELETE /api/favorites/{targetType}/{targetId}", write(uh.Unset))
	mux.HandleFunc("GET /api/favorites", authReq(uh.Mine))
	mux.HandleFunc("GET /api/me/favorites", authReq(uh.Mine))
	mux.HandleFunc("GET /api/me/reviews", authReq(rh.MyReviews))
	mux.HandleFunc("GET /api/me/favorite-groups", authReq(uh.Groups))
	mux.HandleFunc("POST /api/me/favorite-groups", write(uh.CreateGroup))
	mux.HandleFunc("PUT /api/me/favorite-groups/{id}", write(uh.RenameGroup))
	mux.HandleFunc("DELETE /api/me/favorite-groups/{id}", write(uh.DeleteGroup))
	mux.HandleFunc("GET /api/me/point-submits", authReq(uh.MyPointSubmits))
	mux.HandleFunc("GET /api/me/reports", authReq(uh.MyReports))
	mux.HandleFunc("POST /api/points-submit",
		write(middleware.RateLimit(a.rdb, "point-submit", a.cfg.Numbers.PointSubmitPerH, 3600)(uh.PointSubmit)))
	mux.HandleFunc("POST /api/reports", write(middleware.RateLimit(a.rdb, "report", 10, 3600)(uh.Report)))
	mux.HandleFunc("GET /api/me/privacy", authReq(uh.GetPrivacy))
	mux.HandleFunc("PUT /api/me/privacy", write(uh.UpdatePrivacy))
	mux.HandleFunc("PUT /api/me/profile-visibility", write(uh.ProfileVisibility))
	mux.HandleFunc("GET /api/me/export",
		authReq(middleware.RateLimit(a.rdb, "export", a.cfg.Numbers.ExportPerH, 3600)(uh.ExportData)))
	mux.HandleFunc("DELETE /api/me/data", write(uh.DeleteData))

	// 窗口负责人：概览 / 公告 / 公开回应评价
	mh := handler.NewManagerHandler(a.db)
	mux.HandleFunc("GET /api/manager/stations/{id}/summary", authReq(mh.Summary))
	mux.HandleFunc("POST /api/manager/stations/{id}/posts", write(mh.CreatePost))
	mux.HandleFunc("POST /api/reviews/{id}/reply", write(mh.ReplyReview))

	// 打卡 / 签到 / 手账
	mux.HandleFunc("POST /api/checkin", write(ch.Create))
	mux.HandleFunc("GET /api/checkin", authReq(ch.List))
	mux.HandleFunc("GET /api/checkin/calendar", authReq(ch.Calendar))
	mux.HandleFunc("GET /api/checkin/stats", authReq(ch.Stats))
	mux.HandleFunc("GET /api/checkin/{id}", middleware.AuthOptional(a.db, a.cfg)(ch.Detail))
	mux.HandleFunc("DELETE /api/checkin/{id}", write(ch.Delete))
	mux.HandleFunc("GET /api/signin/status", authReq(ch.SigninStatus))
	mux.HandleFunc("POST /api/signin", write(ch.Signin))
	mux.HandleFunc("POST /api/journal", write(jh.Create))
	mux.HandleFunc("GET /api/journal", authReq(jh.List))
	mux.HandleFunc("GET /api/journal/{id}", authReq(jh.Get))
	mux.HandleFunc("PUT /api/journal/{id}", write(jh.Update))
	mux.HandleFunc("DELETE /api/journal/{id}", write(jh.Delete))

	// 社区动态 / 评论 / 关注
	rlComment := middleware.RateLimit(a.rdb, "comment", a.cfg.Numbers.CommentPerH, 3600)
	rlFollow := middleware.RateLimit(a.rdb, "follow", a.cfg.Numbers.FollowPerH, 3600)
	mux.HandleFunc("GET /api/community/feed", middleware.AuthOptional(a.db, a.cfg)(sh.Feed))
	mux.HandleFunc("GET /api/posts", middleware.AuthOptional(a.db, a.cfg)(sh.ListPosts))
	mux.HandleFunc("POST /api/posts", write(sh.CreatePost))
	mux.HandleFunc("GET /api/posts/{id}", middleware.AuthOptional(a.db, a.cfg)(sh.GetPost))
	mux.HandleFunc("PUT /api/posts/{id}", write(sh.UpdatePost))
	mux.HandleFunc("POST /api/posts/{id}/like", write(sh.LikePost))
	mux.HandleFunc("DELETE /api/posts/{id}", write(sh.DeletePost))
	mux.HandleFunc("GET /api/posts/{id}/comments", middleware.AuthOptional(a.db, a.cfg)(sh.ListComments(service.ParentPost)))
	mux.HandleFunc("POST /api/posts/{id}/comments", write(rlComment(sh.CreateComment(service.ParentPost))))
	mux.HandleFunc("GET /api/reviews/{id}/comments", middleware.AuthOptional(a.db, a.cfg)(sh.ListComments(service.ParentReview)))
	mux.HandleFunc("POST /api/reviews/{id}/comments", write(rlComment(sh.CreateComment(service.ParentReview))))
	mux.HandleFunc("DELETE /api/comments/{id}", write(sh.DeleteComment))
	mux.HandleFunc("GET /api/me/follows", authReq(sh.ListFollows))
	mux.HandleFunc("GET /api/users/{id}/follows", middleware.AuthOptional(a.db, a.cfg)(sh.ListUserFollows))
	mux.HandleFunc("GET /api/users/{id}/follow-status", authReq(sh.FollowStatus))
	mux.HandleFunc("POST /api/users/{id}/follow", write(rlFollow(sh.Follow("follow"))))
	mux.HandleFunc("DELETE /api/users/{id}/follow", write(rlFollow(sh.Follow("unfollow"))))

	// 成长任务 / 个人主页
	mux.HandleFunc("GET /api/me/tasks", authReq(th.List))
	mux.HandleFunc("POST /api/tasks/{id}/claim",
		write(middleware.RateLimit(a.rdb, "task-claim", a.cfg.Numbers.TaskClaimPerH, 3600)(th.Claim)))
	mux.HandleFunc("GET /api/users/{id}/profile", middleware.AuthOptional(a.db, a.cfg)(ph.Get))
	mux.HandleFunc("GET /api/me/stats", authReq(ph.MeStats))
	mux.HandleFunc("GET /api/users/{id}/stats", middleware.AuthOptional(a.db, a.cfg)(ph.UserStats))

	// 资料 / 密码 / 通知 / 宠物
	mux.HandleFunc("PUT /api/me/profile", authReq(ah.UpdateProfile))
	mux.HandleFunc("PUT /api/me/password", authReq(ah.ChangePassword))
	mux.HandleFunc("PUT /api/me/fzu/password",
		authReq(middleware.RateLimit(a.rdb, "fzu_pwd", 10, 600)(ah.ChangeFZUPassword)))
	mux.HandleFunc("GET /api/notifications", authReq(uh.Notifications))
	mux.HandleFunc("POST /api/notifications/read", authReq(uh.NotificationsReadAll))
	mux.HandleFunc("POST /api/notifications/{id}/read", authReq(uh.NotificationRead))
	mux.HandleFunc("GET /api/me/pet", authReq(peth.State))
	mux.HandleFunc("POST /api/me/pet/feed", write(peth.Feed))
	mux.HandleFunc("POST /api/me/pet/dress", write(peth.Dress))
	mux.HandleFunc("PUT /api/me/pet/name", write(peth.Rename))
	mux.HandleFunc("GET /api/pet/community", authReq(peth.Community))

	// 上传 / 贴图库 / 手账背景
	mux.HandleFunc("POST /api/uploads",
		write(middleware.RateLimit(a.rdb, "upload", a.cfg.Numbers.UploadPerH, 3600)(uph.Upload)))
	mux.HandleFunc("POST /api/stickers/extract", authReq(uph.StickerExtract))
	mux.HandleFunc("GET /api/stickers", authReq(uph.StickerList))
	mux.HandleFunc("DELETE /api/stickers/{id}", authReq(uph.StickerDelete))
	mux.HandleFunc("POST /api/journal/bg", authReq(uph.JournalBG))

	// 草稿箱
	mux.HandleFunc("GET /api/me/drafts", authReq(dh.List))
	mux.HandleFunc("GET /api/me/drafts/{id}", authReq(dh.Get))
	mux.HandleFunc("POST /api/me/drafts", write(dh.Create))
	mux.HandleFunc("PUT /api/me/drafts/{id}", write(dh.Update))
	mux.HandleFunc("DELETE /api/me/drafts/{id}", write(dh.Delete))

	// 口味画像
	mux.HandleFunc("GET /api/me/taste-profile", authReq(tah.Get))
	mux.HandleFunc("POST /api/me/taste-profile/refresh", write(tah.Refresh))
	mux.HandleFunc("DELETE /api/me/taste-profile", write(tah.Delete))

	// AI 助手
	mux.HandleFunc("GET /api/ai/models", authReq(aih.Models))
	mux.HandleFunc("POST /api/ai/models/test",
		authReq(middleware.RateLimit(a.rdb, "ai-test", 30, 3600)(aih.TestModel)))
	mux.HandleFunc("POST /api/ai/models", authReq(aih.AddModel))
	mux.HandleFunc("PUT /api/ai/models/{id}", authReq(aih.UpdateModel))
	mux.HandleFunc("DELETE /api/ai/models/{id}", authReq(aih.DeleteModel))
	mux.HandleFunc("PUT /api/ai/models/{id}/select", authReq(aih.SelectModel))
	mux.HandleFunc("PUT /api/ai/platform-models/{id}/select", authReq(aih.SelectPlatform))
	mux.HandleFunc("DELETE /api/ai/platform-models/{id}", authReq(aih.DeletePlatform))
	mux.HandleFunc("GET /api/ai/providers", authReq(aih.Providers))
	mux.HandleFunc("POST /api/ai/ask",
		write(middleware.RateLimit(a.rdb, "ai", a.cfg.Numbers.AIPerH, 3600)(aih.Ask)))
	mux.HandleFunc("GET /api/ai/history", authReq(aih.History))
	mux.HandleFunc("DELETE /api/ai/history/{id}", authReq(aih.DeleteHistoryItem))
	mux.HandleFunc("DELETE /api/ai/history", authReq(aih.ClearHistory))

	// 内容类（公开）
	mux.HandleFunc("GET /api/canteens", h.Canteens)
	mux.HandleFunc("GET /api/canteens/{id}", h.CanteenDetail)
	mux.HandleFunc("GET /api/points", h.Points)
	mux.HandleFunc("GET /api/points/map", h.PointsMap)
	mux.HandleFunc("GET /api/points/{id}", h.CanteenDetail)
	mux.HandleFunc("GET /api/dishes", h.Dishes)
	mux.HandleFunc("GET /api/dishes/{id}", h.DishDetail)
	mux.HandleFunc("GET /api/dimensions", h.Dimensions(dimSvc))
	mux.HandleFunc("GET /api/search", h.Search)
	mux.HandleFunc("GET /api/search/hot", h.HotKeywords)
	mux.HandleFunc("GET /api/categories", h.Categories)
	mux.HandleFunc("GET /api/filters/options", h.FilterOptions)
	mux.HandleFunc("GET /api/filters/keywords", h.FilterKeywords)
	mux.HandleFunc("GET /api/rankings", h.Rankings)
	mux.HandleFunc("GET /api/stations", h.Stations)
	mux.HandleFunc("GET /api/stations/compare", h.StationCompare)
	mux.HandleFunc("GET /api/stations/{id}", h.StationDetail)

	// 可选登录接口（登录后个性化，未登录也能用）
	opt := middleware.AuthOptional(a.db, a.cfg)
	mux.HandleFunc("GET /api/recommendations", opt(h.Recommendations))

	// 管理后台（role=1）：与 Node 版一致，全部挂在 /api/admin 下并要求管理员
	adminSvc := service.NewAdminService(a.db, dfaSvc)
	adh := handler.NewAdminHandler(a.db, adminSvc, dimSvc, aiSvc, authSvc, stickerSvc)
	adminReq := middleware.AdminRequired(a.db, a.cfg)
	mux.HandleFunc("POST /api/admin/push/run", adminReq(adh.PushRun))
	mux.HandleFunc("POST /api/admin/stickers/sync", adminReq(adh.StickerSync))
	mux.HandleFunc("GET /api/admin/audit/pending", adminReq(adh.AuditPending))
	mux.HandleFunc("POST /api/admin/audit/{reviewId}", adminReq(adh.AuditHandle))
	mux.HandleFunc("GET /api/admin/point-submits", adminReq(adh.PointSubmits))
	mux.HandleFunc("POST /api/admin/point-submits/{id}/approve", adminReq(adh.PointApprove))
	mux.HandleFunc("POST /api/admin/point-submits/{id}/reject", adminReq(adh.PointReject))
	mux.HandleFunc("GET /api/admin/canteens", adminReq(adh.Canteens))
	mux.HandleFunc("POST /api/admin/canteens", adminReq(adh.CreateCanteen))
	mux.HandleFunc("PUT /api/admin/canteens/{id}", adminReq(adh.UpdateCanteen))
	mux.HandleFunc("DELETE /api/admin/canteens/{id}", adminReq(adh.DeleteCanteen))
	mux.HandleFunc("PUT /api/admin/canteens/{id}/status", adminReq(adh.CanteenStatus))
	mux.HandleFunc("PUT /api/admin/canteens/{id}/position", adminReq(adh.CanteenPosition))
	mux.HandleFunc("GET /api/admin/dimensions", adminReq(adh.Dimensions))
	mux.HandleFunc("POST /api/admin/dimensions", adminReq(adh.CreateDimension))
	mux.HandleFunc("PUT /api/admin/dimensions/{id}", adminReq(adh.UpdateDimension))
	mux.HandleFunc("DELETE /api/admin/dimensions/{id}", adminReq(adh.DeleteDimension))
	mux.HandleFunc("GET /api/admin/filter-groups", adminReq(adh.FilterGroups))
	mux.HandleFunc("POST /api/admin/filter-groups", adminReq(adh.CreateFilterGroup))
	mux.HandleFunc("PUT /api/admin/filter-groups/{id}", adminReq(adh.UpdateFilterGroup))
	mux.HandleFunc("DELETE /api/admin/filter-groups/{id}", adminReq(adh.DeleteFilterGroup))
	mux.HandleFunc("GET /api/admin/filter-options", adminReq(adh.FilterOptionsAdmin))
	mux.HandleFunc("POST /api/admin/filter-options", adminReq(adh.CreateFilterOption))
	mux.HandleFunc("PUT /api/admin/filter-options/{id}", adminReq(adh.UpdateFilterOption))
	mux.HandleFunc("DELETE /api/admin/filter-options/{id}", adminReq(adh.DeleteFilterOption))
	mux.HandleFunc("GET /api/admin/filter-presets", adminReq(adh.FilterPresets))
	mux.HandleFunc("POST /api/admin/filter-presets", adminReq(adh.CreateFilterPreset))
	mux.HandleFunc("PUT /api/admin/filter-presets/{id}", adminReq(adh.UpdateFilterPreset))
	mux.HandleFunc("DELETE /api/admin/filter-presets/{id}", adminReq(adh.DeleteFilterPreset))
	mux.HandleFunc("GET /api/admin/ai-providers", adminReq(adh.AIProviders))
	mux.HandleFunc("POST /api/admin/ai-providers", adminReq(adh.SaveAIProvider))
	mux.HandleFunc("PUT /api/admin/ai-providers/{id}", adminReq(adh.SaveAIProvider))
	mux.HandleFunc("DELETE /api/admin/ai-providers/{id}", adminReq(adh.DeleteAIProvider))
	mux.HandleFunc("GET /api/admin/platform-models", adminReq(adh.PlatformModels))
	mux.HandleFunc("POST /api/admin/platform-models/test", adminReq(adh.TestPlatformModel))
	mux.HandleFunc("POST /api/admin/platform-models", adminReq(adh.SavePlatformModel))
	mux.HandleFunc("PUT /api/admin/platform-models/{id}", adminReq(adh.SavePlatformModel))
	mux.HandleFunc("DELETE /api/admin/platform-models/{id}", adminReq(adh.DeletePlatformModel))
	mux.HandleFunc("GET /api/admin/stations", adminReq(adh.Stations))
	mux.HandleFunc("POST /api/admin/stations", adminReq(adh.CreateStation))
	mux.HandleFunc("PUT /api/admin/stations/{id}", adminReq(adh.UpdateStation))
	mux.HandleFunc("DELETE /api/admin/stations/{id}", adminReq(adh.DeleteStation))
	mux.HandleFunc("PUT /api/admin/stations/{id}/status", adminReq(adh.StationStatus))
	mux.HandleFunc("PUT /api/admin/stations/{id}/manager", adminReq(adh.StationManager))
	mux.HandleFunc("GET /api/admin/dishes", adminReq(adh.Dishes))
	mux.HandleFunc("POST /api/admin/dishes", adminReq(adh.CreateDish))
	mux.HandleFunc("PUT /api/admin/dishes/{id}", adminReq(adh.UpdateDish))
	mux.HandleFunc("DELETE /api/admin/dishes/{id}", adminReq(adh.DeleteDish))
	mux.HandleFunc("PUT /api/admin/dishes/{id}/status", adminReq(adh.DishStatus))
	mux.HandleFunc("GET /api/admin/reports", adminReq(adh.Reports))
	mux.HandleFunc("POST /api/admin/reports/{id}/handle", adminReq(adh.HandleReport))
	mux.HandleFunc("GET /api/admin/users", adminReq(adh.Users))
	mux.HandleFunc("POST /api/admin/users/{id}/status", adminReq(adh.UserStatus))
	mux.HandleFunc("GET /api/admin/users/{id}/content", adminReq(adh.UserContent))
	mux.HandleFunc("GET /api/admin/community/posts", adminReq(adh.CommunityPosts))
	mux.HandleFunc("DELETE /api/admin/community/posts/{id}", adminReq(adh.DeleteCommunityPost))
	mux.HandleFunc("GET /api/admin/reviews", adminReq(adh.ReviewsAdmin))
	mux.HandleFunc("DELETE /api/admin/reviews/{id}", adminReq(adh.DeleteReviewAdmin))
	mux.HandleFunc("GET /api/admin/checkins", adminReq(adh.Checkins))
	mux.HandleFunc("DELETE /api/admin/checkins/{id}", adminReq(adh.DeleteCheckinAdmin))
	mux.HandleFunc("GET /api/admin/fzu-accounts", adminReq(adh.FZUAccounts))
	mux.HandleFunc("PUT /api/admin/fzu-accounts/{uid}/password", adminReq(adh.ResetFZUPassword))
	mux.HandleFunc("GET /api/admin/words", adminReq(adh.Words))
	mux.HandleFunc("POST /api/admin/words", adminReq(adh.AddWord))
	mux.HandleFunc("DELETE /api/admin/words/{id}", adminReq(adh.DeleteWord))
	mux.HandleFunc("GET /api/admin/dashboard", adminReq(adh.Dashboard))
	mux.HandleFunc("GET /api/admin/posts", adminReq(adh.Posts))
	mux.HandleFunc("POST /api/admin/posts", adminReq(adh.CreatePost))
	mux.HandleFunc("DELETE /api/admin/posts/{id}", adminReq(adh.DeletePost))
	mux.HandleFunc("POST /api/admin/maintenance/recalc", adminReq(adh.MaintenanceRecalc))

	// 兜底 404（与 Node 的 not_found 一致：404 + 40401）
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"code":40401,"msg":"接口不存在"}`))
	})

	return withRecover(withLogging(withCORS(methodNotFoundAsJSON(mux))))
}

// methodNotFoundAsJSON 把 ServeMux 的 405（路径存在但方法不匹配）改写为 Node 版口径的 404 JSON：
// Express 无方法级 405，未命中路由统一落到 not_found（404 + 40401）。
func methodNotFoundAsJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(&notFoundRewriter{ResponseWriter: w}, r)
	})
}

type notFoundRewriter struct {
	http.ResponseWriter
	replaced bool
}

func (w *notFoundRewriter) WriteHeader(code int) {
	if code == http.StatusMethodNotAllowed {
		w.Header().Del("Allow")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.ResponseWriter.WriteHeader(http.StatusNotFound)
		_, _ = w.ResponseWriter.Write([]byte(`{"code":40401,"msg":"接口不存在"}`))
		w.replaced = true
		return
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *notFoundRewriter) Write(b []byte) (int, error) {
	if w.replaced {
		return len(b), nil
	}
	return w.ResponseWriter.Write(b)
}

// withCORS 跨域（与 Node 的 cors() 默认行为一致：允许所有来源）
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,PATCH,OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// withLogging 访问日志
func withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
	})
}

// withRecover panic 兜底：转成 500/50001，进程不退出
func withRecover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("panic: %v", rec)
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"code":50001,"msg":"服务器开小差了，请稍后重试","data":null}`))
			}
		}()
		next.ServeHTTP(w, r)
	})
}
