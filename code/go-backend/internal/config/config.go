// Package config 集中读取环境变量，与 Node 版 backend/src/config.js 一一对应。
// 约定：所有可变配置都从环境变量读取，默认值与 docker-compose.yml / config.js 保持一致。
package config

import (
	"os"
	"strconv"
)

// Config 全局配置。字段名用 Go 惯例，但读取的 env 名与 Node 版完全相同。
type Config struct {
	Port      int
	JWTSecret string
	Debug     bool

	MySQL   MySQLConfig
	Redis   RedisConfig
	MinIO   MinIOConfig
	AI      AIConfig
	Matting MattingConfig
	FZUCAS  FZUCASConfig

	Numbers Numbers
}

// MySQLConfig 数据库连接参数（对应 config.js 的 mysql 段）
type MySQLConfig struct {
	Host     string
	Port     int
	User     string
	Password string
	Database string
}

// RedisConfig 缓存/限流（对应 config.js 的 redis 段）
type RedisConfig struct {
	Host string
	Port int
}

// MinIOConfig 图床（对应 config.js 的 minio 段）
type MinIOConfig struct {
	Host     string
	Port     int
	User     string
	Password string
	Bucket   string
}

// AIConfig AI 助手平台默认供应商（对应 config.js 的 ai 段）
type AIConfig struct {
	Provider        string
	BaseURL         string
	APIKey          string
	Model           string
	TimeoutMS       int
	EncKey          string
	MaxCandidates   int
	MaxReviewQuotes int
}

// MattingConfig 抠图微服务（对应 config.js 的 matting 段）
type MattingConfig struct {
	URL       string
	TimeoutMS int
}

// FZUCASConfig 福大统一身份认证（对应 config.js 的 fzu_cas 段）
// base_url + service 均配置 → real（真实 CAS 3.0）；任一缺失 → demo（演示桩口令托管）
type FZUCASConfig struct {
	BaseURL         string
	Service         string
	ValidatePath    string
	TimeoutMS       int
	InitialPassword string
	PasswordMin     int
}

// Numbers 数值常量表（对应 config.js 的 numbers 段）
type Numbers struct {
	MinSamples      int
	UploadMaxBytes  int64
	DHashHamming    int
	ReviewPerH      int
	VotePerH        int
	UploadPerH      int
	AIPerH          int
	PointSubmitPerH int
	PageSize        int

	CheckinPhotosMax int
	FavoriteGroupMax int
	ExportPerH       int
	CommentPerH      int
	TaskClaimPerH    int
	FollowPerH       int
	CommentMaxLen    int
	CommentListMax   int
	FollowListMax    int
	TasteMinSamples  int
	TasteMaxSamples  int
	DraftMax         int
	DraftPayloadMax  int
	DraftSummaryLen  int

	// 成长任务目标（action_type → 累计目标）：1 签到（每日任务，无累计目标）/ 2 点评 / 3 喂食 / 4 收藏 / 5 互动 / 6 分享 / 7 探店打卡
	GrowthTargets map[int]int
	// 头衔贡献分权重
	ContribReview   int
	ContribLike     int
	ContribFavorite int
	ContribCheckin  int
	ContribSpot     int
	// 头衔档位（min 为进入该档所需贡献分）
	TitleTiers []TitleTier
}

// TitleTier 头衔档位
type TitleTier struct {
	Min  int
	Name string
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

func envBool(key string) bool {
	return os.Getenv(key) == "true"
}

// Load 从环境变量构建配置。默认值与 config.js / docker-compose.yml 三处保持一致。
func Load() *Config {
	return &Config{
		Port:      envInt("PORT", 3000),
		JWTSecret: env("JWT_SECRET", "dafu-dev-secret"),
		Debug:     envBool("DEBUG"),

		MySQL: MySQLConfig{
			Host:     env("DB_HOST", "127.0.0.1"),
			Port:     envInt("DB_PORT", 3306),
			User:     env("DB_USER", "root"),
			Password: env("DB_PASSWORD", "dafu_root_2026"),
			Database: env("DB_NAME", "dafu_shike"),
		},
		Redis: RedisConfig{
			Host: env("REDIS_HOST", "127.0.0.1"),
			Port: envInt("REDIS_PORT", 6379),
		},
		MinIO: MinIOConfig{
			Host:     env("MINIO_HOST", "127.0.0.1"),
			Port:     envInt("MINIO_PORT", 9000),
			User:     env("MINIO_USER", "dafu-minio"),
			Password: env("MINIO_PASSWORD", "dafu-minio-2026"),
			Bucket:   env("MINIO_BUCKET", "dafu-images"),
		},
		AI: AIConfig{
			Provider:        env("AI_PROVIDER", "openai"),
			BaseURL:         env("AI_BASE_URL", ""),
			APIKey:          env("AI_API_KEY", ""),
			Model:           env("AI_MODEL", ""),
			TimeoutMS:       envInt("AI_TIMEOUT_MS", 60000),
			EncKey:          env("AI_ENC_KEY", ""),
			MaxCandidates:   6,
			MaxReviewQuotes: 2,
		},
		Matting: MattingConfig{
			URL:       env("MATTING_URL", "http://matting:8000"),
			TimeoutMS: envInt("MATTING_TIMEOUT_MS", 30000),
		},
		FZUCAS: FZUCASConfig{
			BaseURL:         env("FZU_CAS_BASE_URL", ""),
			Service:         env("FZU_CAS_SERVICE", ""),
			ValidatePath:    env("FZU_CAS_VALIDATE_PATH", "/serviceValidate"),
			TimeoutMS:       envInt("FZU_CAS_TIMEOUT_MS", 10000),
			InitialPassword: env("FZU_CAS_INITIAL_PASSWORD", "FZU521"),
			PasswordMin:     envInt("FZU_CAS_PASSWORD_MIN", 6),
		},
		Numbers: Numbers{
			MinSamples:      3,
			UploadMaxBytes:  5 * 1024 * 1024,
			DHashHamming:    5,
			ReviewPerH:      10,
			VotePerH:        60,
			UploadPerH:      30,
			AIPerH:          20,
			PointSubmitPerH: 5,
			PageSize:        10,

			CheckinPhotosMax: 9,
			FavoriteGroupMax: 20,
			ExportPerH:       3,
			CommentPerH:      30,
			TaskClaimPerH:    30,
			FollowPerH:       60,
			CommentMaxLen:    300,
			CommentListMax:   200,
			FollowListMax:    200,
			TasteMinSamples:  5,
			TasteMaxSamples:  200,
			DraftMax:         100,
			DraftPayloadMax:  64 * 1024,
			DraftSummaryLen:  80,

			GrowthTargets:   map[int]int{2: 20, 3: 3, 4: 8, 5: 50, 6: 3, 7: 10},
			ContribReview:   10,
			ContribLike:     2,
			ContribFavorite: 1,
			ContribCheckin:  5,
			ContribSpot:     3,
			TitleTiers: []TitleTier{
				{Min: 0, Name: "美食新客"},
				{Min: 60, Name: "校园食探"},
				{Min: 150, Name: "风味向导"},
				{Min: 350, Name: "食堂老饕"},
				{Min: 700, Name: "知食份子"},
			},
		},
	}
}
