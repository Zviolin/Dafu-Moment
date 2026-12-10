# code · 代码目录说明

> **AI 接手第一站**：[`../AI-START-HERE.md`](../AI-START-HERE.md)；**项目全景、代码地图、开发规范**：见上级目录 [`../AGENTS.md`](../AGENTS.md)。
> **项目介绍、功能、演示账号与公网部署**：见上级目录 [`../README.md`](../README.md)。
>
> 本文件只说明 `code/` 目录本身，避免与根 README 重复维护。

## 目录

| 路径 | 用途 |
|--|--|
| `docker-compose.yml` | 六容器编排：mysql / redis / minio / matting / backend / frontend，对外 8095 |
| `docker-compose.node.yml` | Node 回退编排（默认不用） |
| `.env.example` | 环境变量模板；复制为 `.env` 后改强口令 |
| `go-backend/` | **默认后端**（Go，202 条路由，监听 3000） |
| `backend/` | Node 回退版（Express，契约对照保留，不再加新功能） |
| `frontend/` | Vue 3 + Element Plus 前端（38 个前台页面 + 5 个后台页面 + admin-layout 布局）+ Capacitor 安卓壳（`android/`） |
| `tests/` | 全量冒烟 / API 集成 / E2E / 十轮验收 / 历史走查 |
| `matting/` | U2Net 贴图抠图服务（内网 8000） |
| `deploy/` | 离线镜像包（`images/dafu-images.tar`）+ 部署/升级/迁移脚本 + 隧道/防火墙脚本 |
| `data/` | 3.0 链路数据与 DDL（非默认运行链） |
| `backups/` | UI 改造前快照（只读，不参与构建） |
| `docs/` | 发布检查单、演示 runbook、回滚计划、安卓打包说明 |
| `app/` | 已签名 APK（`DaFuShiKe-Capacitor-v1.0.11.apk`）+ keystore（不入库/不入 zip） |
| `tools/` | 构建 / 检查辅助脚本 |

## 默认后端

`docker-compose.yml` 的 `backend` 直接构建 `go-backend/`，监听 3000：

```
cmd/server/main.go       入口
internal/app/app.go      202 条路由装配
internal/handler/        参数解析与响应（薄）
internal/service/        业务逻辑
internal/store/          MySQL / Redis / MinIO
api/openapi.yaml         202 条路由的 OpenAPI 3（脚本生成）
```

Node 回退：`docker compose -f docker-compose.yml -f docker-compose.node.yml up -d --build --force-recreate backend`。
默认运行库为 `dafu`（`backend/sql/init.sql` 共 88 表，旧链在用约 30 张）；3.0 链路 `data/db3/` 与 `dafu_shike` 不是默认运行链。

## 快速启动

```bash
cd code
cp .env.example .env      # Windows: copy .env.example .env
# 至少改 DB_PASSWORD / MINIO_PASSWORD / JWT_SECRET；生产设 DEBUG=false
DOCKER_BUILDKIT=0 docker compose up -d --build
docker compose ps
```

访问：

- 前台/后台：<http://localhost:8095>
- API 健康检查：<http://localhost:3000/api/health>（仅 127.0.0.1）

Windows 中文路径下建议 `DOCKER_BUILDKIT=0`，legacy builder 更稳。

## 校验与测试

```bash
# 前端
cd frontend
npm run verify:ui
npm run build

# Go 后端
cd ../go-backend
bash scripts/verify.sh
go run scripts/gen_openapi.go   # 路由变更后重新生成 OpenAPI

# 接口与浏览器回归（需服务健康）
cd ../tests
node full-smoke.mjs              # 当前 124 项
node api-integration.test.mjs    # 当前 37 项
node e2e-verify.test.mjs         # 当前 11 项（需 Playwright/Chromium）
```

## 重要边界

- `.env*`、`backend` 的密钥、`frontend/android/keystore.properties`、
  `app/keystore/dafushike.keystore` **绝不能公开或入库**；keystore 丢失会导致已安装 App 无法升级。
- 生产绝不开启 `DEBUG=true`（验证码会回显明文）。
- `frontend/dist`、`node_modules`、`backups`、`tests/report` 是生成物/留档，不要手改。
- 修改接口先改 `开发文档/03-接口文档.md`，Go 版再生成 OpenAPI；修改表结构必须加 migration + rollback。
- 详细规范见 `../AGENTS.md` 第 7、10 节与 `../开发文档/06/07`。
