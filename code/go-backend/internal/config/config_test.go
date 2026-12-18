package config

import "testing"

func clearEnv(t *testing.T, keys ...string) {
	t.Helper()
	for _, k := range keys {
		t.Setenv(k, "")
	}
}

func TestLoadDefaults(t *testing.T) {
	clearEnv(t, "PORT", "DEBUG", "JWT_SECRET", "DB_HOST", "DB_PORT", "DB_NAME", "DB_PASSWORD", "AI_PROVIDER", "AI_ENC_KEY", "FZU_CAS_INITIAL_PASSWORD")
	cfg := Load()
	if cfg.Port != 3000 {
		t.Fatalf("Port=%d want 3000", cfg.Port)
	}
	if cfg.Debug {
		t.Fatal("DEBUG 缺省必须为 false")
	}
	if cfg.JWTSecret != "dafu-dev-secret" {
		t.Fatalf("JWTSecret=%q", cfg.JWTSecret)
	}
	if cfg.MySQL.Database != "dafu_shike" || cfg.MySQL.Port != 3306 {
		t.Fatalf("MySQL 缺省值异常: %+v", cfg.MySQL)
	}
	if cfg.AI.Provider != "openai" || cfg.AI.APIKey != "" {
		t.Fatalf("AI 缺省值异常: %+v", cfg.AI)
	}
	if cfg.FZUCAS.InitialPassword != "FZU521" {
		t.Fatalf("FZU 初始口令缺省值异常: %q", cfg.FZUCAS.InitialPassword)
	}
}

func TestLoadNumberConstants(t *testing.T) {
	cfg := Load()
	n := cfg.Numbers
	if n.MinSamples != 3 || n.UploadMaxBytes != 5*1024*1024 || n.PageSize != 10 {
		t.Fatalf("基础常量异常: %+v", n)
	}
	if n.ReviewPerH != 10 || n.VotePerH != 60 || n.AIPerH != 20 || n.PointSubmitPerH != 5 || n.ExportPerH != 3 {
		t.Fatalf("限流常量异常: %+v", n)
	}
	if n.CommentMaxLen != 300 || n.CheckinPhotosMax != 9 || n.FavoriteGroupMax != 20 || n.DraftMax != 100 {
		t.Fatalf("业务上限常量异常: %+v", n)
	}
	if len(n.GrowthTargets) != 6 || n.GrowthTargets[1] != 10 || n.GrowthTargets[6] != 3 {
		t.Fatalf("GrowthTargets 异常: %+v", n.GrowthTargets)
	}
	if len(n.TitleTiers) != 5 || n.TitleTiers[0].Name != "美食新客" || n.TitleTiers[4].Min != 700 {
		t.Fatalf("TitleTiers 异常: %+v", n.TitleTiers)
	}
}

func TestLoadOverrides(t *testing.T) {
	t.Setenv("PORT", "4001")
	t.Setenv("DEBUG", "true")
	t.Setenv("JWT_SECRET", "s3cr3t")
	t.Setenv("DB_HOST", "mysql")
	t.Setenv("DB_PORT", "3307")
	t.Setenv("DB_NAME", "dafu")
	t.Setenv("DB_PASSWORD", "pw")
	t.Setenv("AI_PROVIDER", "anthropic")
	t.Setenv("AI_API_KEY", "k")
	t.Setenv("FZU_CAS_BASE_URL", "https://sso.example")
	t.Setenv("FZU_CAS_SERVICE", "https://app/cb")
	cfg := Load()
	if cfg.Port != 4001 || !cfg.Debug || cfg.JWTSecret != "s3cr3t" {
		t.Fatalf("覆盖未生效: %+v", cfg)
	}
	if cfg.MySQL.Host != "mysql" || cfg.MySQL.Port != 3307 || cfg.MySQL.Database != "dafu" || cfg.MySQL.Password != "pw" {
		t.Fatalf("MySQL 覆盖未生效: %+v", cfg.MySQL)
	}
	if cfg.AI.Provider != "anthropic" || cfg.AI.APIKey != "k" {
		t.Fatalf("AI 覆盖未生效: %+v", cfg.AI)
	}
	if cfg.FZUCAS.BaseURL == "" || cfg.FZUCAS.Service == "" {
		t.Fatalf("FZU CAS 覆盖未生效: %+v", cfg.FZUCAS)
	}
}

func TestEnvIntInvalidFallsBack(t *testing.T) {
	t.Setenv("PORT", "not-a-number")
	cfg := Load()
	if cfg.Port != 3000 {
		t.Fatalf("非法 PORT 应回落缺省 3000，实际 %d", cfg.Port)
	}
}

func TestEnvBoolOnlyTrue(t *testing.T) {
	t.Setenv("DEBUG", "TRUE")
	if Load().Debug {
		t.Fatal("DEBUG 仅字面量 true 才开启")
	}
	t.Setenv("DEBUG", "true")
	if !Load().Debug {
		t.Fatal("DEBUG=true 应开启")
	}
}
