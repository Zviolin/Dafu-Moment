# 测试目录

| 文件 | 类型 | 说明 |
|--|--|--|
| `smoke.sh` | 只读冒烟 | 对运行中的 Go/Node 服务跑 12 个只读接口 + 401/404 断言 |
| `e2e-gaps.mjs` | 端到端专项 | 上传/MinIO、抠图、AI 全链路、限流阈值、管理写效果、推送、清理 |

## 运行冒烟测试

```bash
BASE_URL=http://127.0.0.1:3000 bash test/smoke.sh
```

## 运行端到端专项

前置条件：

1. `code/` 下已启动默认栈 `mysql / redis / minio / matting / backend`（`cd code && docker compose -f docker-compose.yml up -d`，backend 即 Go 版）。
2. Node 20+；脚本通过 `docker exec` 读取验证码与执行测试 SQL，因此需要本机 Docker。
3. 演示账号可用：`admin/admin123`、学号 `999000008/999000009` + 统一初始口令（默认 `FZU521`）。

```bash
cd code/go-backend
node test/e2e-gaps.mjs
# 可选环境变量：
# BASE_URL 默认 http://127.0.0.1:3000（compose）；本地 go run 时用 3001
# FE_URL   默认 http://127.0.0.1:8095（用于 /img 回读）
# MOCK_PORT 默认 9011（容器经 host.docker.internal 访问本机 LLM 桩）
# COVERS_DIR 默认 ../../backend/assets/covers/cover/202610
```

说明：

- AI 用本地协议桩模拟 OpenAI / Anthropic，验证完整调用链；真实厂商调用需配置
  `AI_API_KEY` 或后台平台模型后另行验证。
- 脚本会临时创建并清理点位/档口/菜品/敏感词/评价/模型；测试上传图会残留 1~2 个小对象。
- 限流用例共享 Redis 固定窗口，短时间内重复执行可能命中 429；等待窗口结束再跑。