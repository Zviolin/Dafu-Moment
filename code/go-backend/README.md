# 大福食刻 Go 后端

> **默认后端已切换为 Go 版**：`code/docker-compose.yml` 的 `backend` 服务直接构建
> `code/go-backend`，监听 **3000**，前端 Nginx 无需任何改动。原 Node 版代码与镜像定义完整保留，
> 用 `code/docker-compose.node.yml` 可一键回退。前端无需改动即可对接；2026-12-11 前端单独完成 UI 规范等值 token 化，功能与视觉不变（见 `开发文档/13-UI规范落地记录.md`）；
> 本地单独 `go run` 时仍默认 3001，避免与 compose 的 3000 冲突。

## 状态总览

- 路由 **202 条**：与 `backend/src/routes/index.js` 的 201 条一一对应（含全部 70 个管理后台接口），另新增 1 条 `GET /users/:id/follows`（任意用户关注/粉丝列表）。
- 已迁移模块：认证/统一身份、点位/档口/菜品/搜索/推荐/榜单/筛选、点评与机审、收藏/分组/点位提交/举报/隐私、
  打卡/签到/手账、社区动态/评论/关注、成长任务/头衔/宠物、草稿、贴图库、口味画像、AI 助手（多模型/平台托管/降级）、
  档口负责人、个人数据导出/删除、个性化推送（调度器）、管理后台全量。
- Node 后端、前端功能均未改动；前端 UI 规范整理（等值 token 化 + 分层检查）见 `开发文档/13-UI规范落地记录.md`。

### 验证方式（共享库顺序对比法）

Node（3000）与 Go（3001）并行实例指向同一 MySQL/Redis/MinIO。对同一状态分别调用两端接口，
逐字段比对 `{status, code, msg, data}`（对象键排序后比较），写接口用「先 Node 后 Go / 各建各删」避免共享状态干扰：

| 模块 | 结果 |
|--|--|
| 12 个只读核心接口 | 12/12 |
| 认证（含 FZU SSO / 验证码 / 限流） | 11/13（2 项为限流计数与学号姓名映射的测试假差异） |
| 点评 / 收藏隐私 / 打卡签到手账 / 社区 / 任务宠物资料 | 23/23 · 25/25 · 25/25 · 27/27 · 19/19 |
| 新增接口（filters/keywords、stations/{id}、stations/compare、me/export、me/data、manager、reply） | 11/11 + 13/13 |
| 管理后台（26 个读接口 + 56 项写/校验） | 26/26 + 56/56 |
| 管理后台流程（审核/举报/点位提交/FZU 重置/重算/贴纸同步） | 13/13 |

### 端到端专项（2026-12-11）

| 专项 | 内容 | 结果 |
|--|--|--|
| 图片上传 / MinIO | 上传→MinIO 回读字节一致、Content-Type、dHash 判重 409、>5MB 413 | 8/8 |
| 贴纸抠图 | matting 实际出图（PNG >2KB）→ 回读 200 → 列表 → 删除后对象 404 | 6/6 |
| AI 全链路 | 连通性探测、OpenAI 协议、Anthropic 协议、平台托管模型、对话留痕、LLM 不可用降级 | 8/8 |
| 限流 | 点位提交 5 次后 429、导出 3 次后 429；Redis 停机时降级放行 | 3/3 |
| 管理写效果 | 坐标落库+地图、菜品推荐开/关、负责人概览+公告、敏感词 level1 打码 / level3 转人工+审核、档口/菜品/点位上下架对前台可见性、禁言用户写入拦截 40302 | 12/12 |
| 推送 | 周报/每日真实写通知 + 7 天去重；调度器启动自检（TZ 模拟本地 8:00）自动触发每日推送 | 5/5 |
| 前端页面 | 公开页 + 登录态页 17 个页面，接口 200、无控制台错误 | 17/17 |

> 说明：Node 版 `manager` 三个接口引用未导出的 `load_user`，运行时报 500；
> Go 版按 `manager.service.js` 的预期语义实现（401/403/负责人校验），不复制该缺陷。
>
> 端到端测试期间发现并修复了一个真实缺陷：`recommendedBit` 把布尔 `true` 误判为空串，
> 导致新增/编辑菜品时「推荐」标记始终为 0。已修复并补充 `TestRecommendedBit` 回归测试。

### 测试边界（诚实说明）

- 差分测试证明两端一致，不等同于对业务规则本身的单元证明；关键纯函数已补单元测试
  （分页、scope 解析、标签归一、JSON 列解码、推送调度判定、推荐标记）。
- **AI 部分没有真实厂商密钥**（`AI_API_KEY` 为空、平台模型表为空），因此用兼容
  OpenAI / Anthropic 协议的本地桩服务验证了完整 HTTP 调用链路、密钥加解密、模型选择与降级；
  真实供应商调用需要配置密钥后再跑一次同样的用例。
- 限流用例共用 Redis 固定窗口，脚本连跑可能触发 429；这是测试痕迹，不是逻辑差异。
- 前端验证覆盖主要页面加载与接口返回，未逐一点击上传、发布等全部交互；
  这些写路径由 API 层专项用例覆盖。
- 测试脚本会临时创建点位/档口/菜品/敏感词/评价并在结束时清理；上传测试图会残留
  1~2 个约 20KB 的 MinIO 对象（无删除接口，属正常产物）。

## 目录结构（golang-standards/project-layout + uber-go 风格）

```
go-backend/
├── cmd/server/main.go            # 入口：配置 → DB/Redis/MinIO → 路由 → 推送调度 → 优雅关闭
├── internal/
│   ├── app/app.go                # 202 条路由装配 + CORS/日志/panic 兜底/404
│   ├── config/config.go          # env → 配置（变量名与 Node 版一致，含 Numbers/FZU/AI）
│   ├── middleware/
│   │   ├── auth.go               # 四档鉴权（optional/required/write/admin）+ 禁言懒恢复
│   │   └── ratelimit.go          # Redis 固定窗口限流，Redis 故障降级放行
│   ├── handler/                  # 只做参数解析与响应封装
│   ├── service/                  # 业务逻辑（与 Node services/*.js 一一对应）
│   ├── store/                    # mysql（行归一化）/ redis / minio
│   ├── pkg/
│   │   ├── response/             # {code,msg,data} + 五位业务码
│   │   ├── captcha/  dfa/        # SVG 验证码 / 敏感词 Trie
│   │   ├── imagehash/            # dHash + JPEG/PNG/WebP 嗅探
│   │   ├── secretbox/            # AES-256-GCM（用户/平台 API Key）
│   │   └── schema/               # 可选表/列探测（未落库时降级）
│   └── model/                    # 共享 DTO（分页 PageQuery/PageResult）
├── migrations/README.md          # 与 ../backend/sql 的对应关系与降级表清单
├── api/openapi.yaml              # 202 条路由的 OpenAPI 3（由脚本生成）
├── configs/env.example           # 环境变量模板（.env 不入库）
├── scripts/
│   ├── gen_openapi.go            # 从 app.go 路由注册表生成 OpenAPI
│   └── verify.sh                 # gofmt + build + vet + test
├── test/
│   ├── smoke.sh                  # 运行中服务的只读冒烟测试
│   ├── e2e-gaps.mjs              # 上传/抠图/AI/限流/管理写/推送 端到端专项
│   └── README.md                 # 两类测试的运行方式与前置条件
├── Dockerfile                    # 多阶段构建（golang:1.23-alpine → alpine:3.20，非 root）
├── .dockerignore
├── Makefile
├── .gitignore
└── go.mod
```

> Compose 文件在上一级 `code/`：`docker-compose.yml` 的 `backend` 默认构建本目录；
> `docker-compose.node.yml` 用于回退 Node 后端。

## 本地运行

```bash
cd code/go-backend
go mod tidy
go run ./cmd/server            # 监听 3001；PORT 可覆盖
curl http://localhost:3001/api/health
```

环境变量模板见 [`configs/env.example`](configs/env.example)；变量名与 Node 版同名同义
（`DB_*`、`REDIS_*`、`MINIO_*`、`JWT_SECRET`、`AI_*`、`FZU_CAS_*`、`DEBUG`）。
`DB_NAME` 缺省 `dafu_shike`（与 `config.js` 一致）；compose 中通过 env 覆盖为 `dafu`。
**JWT_SECRET 与 Node 版一致，令牌双端通用。**

## 校验与测试

```bash
bash scripts/verify.sh                 # gofmt + build + vet + 单元测试
BASE_URL=http://127.0.0.1:3000 bash test/smoke.sh   # compose 默认后端（Go）
BASE_URL=http://127.0.0.1:3001 bash test/smoke.sh   # 本地 go run 时
go run scripts/gen_openapi.go          # 路由变更后重新生成 api/openapi.yaml
```

## 前端对接（不改前端源码 / UI）

前端 Nginx 固定反代 `backend:3000`。compose 的 `backend` 服务现在就是 Go 版，
所以**前端代码、Nginx 配置、UI 都不需要改**，直接访问 `http://127.0.0.1:8095` 即走 Go：

- 前端 `src/`、`dist`、UI 均未修改。
- `/img/` 仍直连 MinIO（与 Node 版共用同一图床桶）。
- 回退 Node 后前端同样无需改动。

已用真实浏览器（Chrome headless + CDP）在 8095 上跑过公开页（首页 / 列表 / 搜索 /
点位 / 档口 / 菜品 / 社区 / AI）与登录态页（我的 / 收藏 / 点评 / 通知 / 任务 / 宠物 /
设置），接口全部 200，无控制台异常。替换容器后再次复验通过。

## Docker（默认部署即 Go）

```bash
cd code
# Windows 中文路径下 legacy builder 更稳（BuildKit 在中文路径可能崩溃）
DOCKER_BUILDKIT=0 docker compose -f docker-compose.yml up -d --build backend
docker compose -f docker-compose.yml up -d --force-recreate frontend
```

- `backend` 服务 `build: ./go-backend`，容器名 `dafu-backend`，监听 `127.0.0.1:3000`。
- Dockerfile 多阶段构建、非 root、健康检查跟随 `PORT`；`.dockerignore` 排除测试与配置模板。
- `matting` 目录已补 `Dockerfile` + `requirements.txt`，可全新构建。
- 回退 Node：`docker compose -f docker-compose.yml -f docker-compose.node.yml up -d --build --force-recreate backend`。

## 契约兼容要点

| 项 | 做法 |
|--|--|
| 响应信封 | 成功 `{code:0,msg:"ok",data}`；错误 data 为空时省略该字段（同 Node error.js） |
| 业务码 | 40001/40101/40301/40302/40401/40402/42901/50001/50301 |
| 字段名 | snake_case，不做 CamelCase 转换 |
| 时间 | DATETIME → UTC ISO8601（毫秒 + Z，与 `Date.toJSON()` 同形） |
| DECIMAL | 按列类型转 float64（VARCHAR 数字串保持字符串，避免学号被误转） |
| JSON 列 | 后台原始行查询按 mysql2 口径解析为对象/数组 |
| 重复键 | 409 + 40402「重复操作：该记录已存在」 |
| 鉴权 | Bearer JWT（HS256，claims: uid/exp），四档中间件；`/api/admin/*` 统一 `AdminRequired` |
| 限流 | `rl:{action}:{uid}:{bucket}` 固定窗口，Redis 不可用降级放行 |

## 已知边界

- Node 版管理后台的 `manager/stations/:id/summary`、`manager/stations/:id/posts`、`reviews/:id/reply`
  在运行时报 500（`load_user is not a function`），Go 版按业务预期实现，未复刻缺陷。
- 发布前仍需完成的安全项（与 Node 版相同）：替换默认演示凭据、关闭 `DEBUG`、`keystore` 与 `.env*` 不入库。
