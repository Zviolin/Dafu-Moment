# 大福食刻 DAFU MOMENT · 项目全景与 AI Agent 阅读指南

> **这份文档的用途**：让第一次接触项目的人，或一个没有任何上下文的 AI Agent，
> 在 15–30 分钟内建立完整心智模型：项目是什么、代码在哪、请求怎么走、规范是什么、改完怎么验。
>
> **最快入口**：先看 [AI-START-HERE.md](AI-START-HERE.md)（10 分钟速览 + 硬规则 + 继续工作流程），再回到本文查细节。
> **阅读顺序**：先读本文第 1–5 节（心智模型与代码地图），再按第 8 节启动，
> 最后按第 9–11 节动手和验收。需要细节时再跳转到 `开发文档/` 对应篇目。
>
> **口径优先级**：当前代码 > `code/go-backend/api/openapi.yaml`（机器可读接口） >
> `开发文档/03-接口文档.md`（业务口径） > `开发文档/10-全量功能测试报告.md`（历史基线）。
> 发现文档与代码不一致，以代码为准，并回头修文档。

---

## 1. 一句话理解项目

**大福食刻**是福州大学校园就餐点评平台：学生查食堂/档口/菜品 → 看多维评分与真实点评 →
收藏「想吃」→ 写点评/打卡/社区动态；附带 AI 助手「福宝」、成长任务与宠物、点位众包提交、
管理后台。**纯内容平台，不做外卖、下单、支付。**

核心业务对象只有四层：

```
点位 canteen（食堂/商圈/学生街/周边）
  └── 档口 station
        └── 菜品 dish
              └── 评价 review（多维评分 + 图片 + 状态机）
```

外加：用户 `user`、收藏 `favorite`、关注 `follow`、社区 `post`、通知 `notification`、
点位提交 `point_submit`、AI 会话 `ai_conversation`、任务/金币/宠物等。

---

## 2. 运行时架构（先记住这张图）

```
浏览器 / Capacitor App
        │
        ▼
frontend Nginx :8095
  ├─ SPA 静态文件（Vue 3 构建产物）
  ├─ /api/*  → backend:3000
  └─ /img/*  → minio:9000/dafu-images/（图片直连，7 天强缓存）
        │
        ▼
Go backend :3000（默认；code/go-backend）
  ├─ MySQL 8  :3306   业务数据（默认库 dafu，init.sql 88 表，旧链在用约 30 张）
  ├─ Redis     :6379  限流 / 缓存 / 固定窗口
  └─ MinIO     :9000  图片对象存储
        │
        └─ matting :8000  U2Net 贴纸抠图（仅内网）
```

- **默认后端是 Go**，不是 Node。`code/docker-compose.yml` 的 `backend` 构建 `code/go-backend`。
- Node 版 `code/backend` 完整保留，仅作为契约对照与回退：`docker-compose.node.yml`。
- 前端只依赖相对路径 `/api`、`/img`，换域名/IP 不需要改前端。
- 本地 Go 直接 `go run` 默认 3001；compose 内通过 `PORT=3000` 覆盖。

### API 统一约定

- 前缀 `/api`，响应信封 `{code, msg, data}`，`code === 0` 成功。
- 鉴权 `Authorization: Bearer <JWT>`，四档：公开 / 可选登录 / 必须登录 / 管理员。
- 字段 `snake_case`；DATETIME 转 UTC ISO8601；错误码五位（如 `40401` 内容不存在、`40302` 禁言）。
- 详细端点：`code/go-backend/api/openapi.yaml`（202 条）；业务说明：`开发文档/03-接口文档.md`。

---

## 3. 仓库地图（交付包根目录）

```
大福食刻/
├── AI-START-HERE.md          # AI 接手指南：10 分钟速览 + 硬规则 + 继续工作流程
├── README.md                 # 项目介绍 + 快速开始 + 演示账号 + 部署
├── AGENTS.md                 # 本文：人类与 AI 的全景手册
├── 开发文档/                 # 01–15 通用规范与基线；变更记录/ 放单次功能落地记录（非规范）
├── 规范参考/                 # Ant Design / Airbnb JS / Feature-Sliced / Go 规范摘要卡片
└── code/
    ├── docker-compose.yml    # 六容器编排（默认 Go 后端）
    ├── docker-compose.node.yml # Node 回退编排
    ├── .env.example          # 环境变量模板（复制为 .env）
    ├── go-backend/           # 默认后端（Go，202 路由）
    ├── backend/              # Node 回退版（契约对照，不再加新功能）
    ├── frontend/             # Vue 3 + Element Plus 前端
    ├── tests/                # API 冒烟 / 集成 / E2E / 十轮验收
    ├── matting/              # U2Net 抠图服务
    ├── deploy/               # 离线镜像包 + 部署/升级/迁移脚本（deploy.md）
    ├── data/                 # 3.0 链路数据与 DDL（非默认运行链）
    ├── backups/              # UI 改造前快照（只读，不参与构建）
    └── tools/                # 构建/检查辅助脚本
```

> `code/frontend/dist`、`code/frontend/node_modules`、`code/backups`、`code/tests/report`
> 都是生成物或留档，不要手改；改源码后重新构建。

### 3.1 30 分钟读码路线（人类与 AI 通用）

按这个顺序打开文件，能最快建立“请求怎么走、页面怎么组织”的直觉：

1. `code/go-backend/internal/app/app.go` —— 202 条路由总表，先看有哪些域；
2. `code/go-backend/internal/middleware/auth.go` —— 四档鉴权，理解谁能调什么；
3. `code/go-backend/internal/service/catalog.go`、`search.go` —— 点位/档口/菜品与搜索主链路；
4. `code/frontend/src/router/index.js` —— 页面地图与登录/管理员守卫；
5. `code/frontend/src/api/http.js`、`api/index.js` —— JWT 注入、响应解包、按域请求；
6. `code/frontend/src/views/home-view.vue`、`search-view.vue` —— 首页与地图搜索两个主场景；
7. `code/frontend/src/styles/global.css` —— 设计 token 与全局样式；
8. `code/tests/full-smoke.mjs` —— 当前接口行为的可执行清单（125 项）。

遇到不确定的域，先在 `app.go` 找路由，再顺着 `handler → service → store` 读；
前端则从 `router` 找页面，再顺着 `view → component → api → store` 读。

---

## 4. Code 部分：后端地图

### 4.1 Go 后端（默认）

```
code/go-backend/
├── cmd/server/main.go            # 入口：配置 → DB/Redis/MinIO → 路由 → 推送调度 → 优雅关闭
├── internal/
│   ├── app/app.go                # 202 条路由装配 + CORS/日志/panic 兜底/404
│   ├── config/config.go          # env → 配置（DB/Redis/MinIO/JWT/AI/FZU/限流）
│   ├── middleware/
│   │   ├── auth.go               # 四档鉴权（optional/required/write/admin）+ 禁言
│   │   └── ratelimit.go          # Redis 固定窗口；Redis 故障降级放行
│   ├── handler/                  # 只做参数解析与响应封装（薄）
│   ├── service/                  # 业务逻辑（catalog/review/ai/follow/post/…）
│   ├── store/                    # mysql / redis / minio 封装
│   ├── model/                    # 分页等共享模型
│   └── pkg/                      # response / captcha / dfa / imagehash / secretbox / schema
├── api/openapi.yaml              # 202 条路由的 OpenAPI 3（脚本生成）
├── migrations/                   # 增量 SQL（配合 backend/sql/migration）
├── scripts/verify.sh             # gofmt + build + vet + 单测
└── test/smoke.sh                 # 运行中服务的只读冒烟
```

**分层纪律**：`handler` 只取参数、校验、调 `service`；`service` 不拼 HTTP 响应；
`store` 不写业务；SQL 必须参数化。新增接口时：

1. `internal/app/app.go` 注册路由；
2. `internal/handler/<domain>.go` 解析参数；
3. `internal/service/<domain>.go` 写业务与事务；
4. 回到本文档 / `开发文档/03-接口文档.md` 补一行；
5. `go run scripts/gen_openapi.go` 重新生成 `api/openapi.yaml`；
6. `code/tests/` 补测试。

### 4.2 Node 回退版

`code/backend/src/` 是原 Express 实现：`routes/index.js` + `services/*.js` + `db/`。
它**只用于回退和对照契约**，不要在这里加新功能。Node 版与 Go 版共用 MySQL/Redis/MinIO/JWT。

### 4.3 关键后端域

| 域 | 位置 | 说明 |
|--|--|--|
| 认证/统一身份 | `handler/auth.go`、`service/auth.go` | JWT、验证码、FZU CAS/demo、口令托管 |
| 内容目录 | `service/catalog.go`、`dishes.go`、`station.go` | 点位/档口/菜品/分类 |
| 搜索/推荐 | `service/search.go`、`recommend.go` | 菜品优先排序；四分组（点位/档口/菜品/用户） |
| 点评 | `service/review.go`、`aggregation.go` | 多维评分、机审、聚合、申诉、回应 |
| 社交 | `service/community.go`、`follow.go`、`post.go`、`comment.go` | 关注/粉丝、动态、评论、点赞 |
| 收藏/提交/举报 | `service/favorites.go`、`privacy.go`、`admin.go` | 想吃、点位众包、隐私导出/删除 |
| AI | `service/ai.go` | 多模型、平台托管、连通性测试、失败降级 |
| 任务/宠物 | `service/task.go`、`pet.go`、`title.go` | 金币、装扮、等级、头衔 |
| 媒体 | `service/media.go`、`sticker.go`、`store/minio.go` | 上传、dHash、抠图、对象存储 |

---

## 5. Code 部分：前端地图

```
code/frontend/src/
├── main.js                 # 入口：Pinia + Router + Element Plus
├── App.vue                 # 全局壳：顶栏 / 底部 tabbar / 页脚 / 悬浮 AI / 通知抽屉
├── router/index.js         # 48 个顶层路由（含重定向）+ 6 个后台子路由 + 登录/管理员守卫
├── views/                  # 38 个前台页面（+ views/admin/ 6 个后台页面）
├── components/             # 20 个自研组件（卡片/上传/地图/评分/搜索弹窗/页面顶栏…）
├── api/
│   ├── http.js             # axios：JWT 注入、{code,data} 解包、错误提示
│   ├── index.js            # 23 个 api_xxx 对象，按域分组
│   └── admin.js            # 管理端请求
├── stores/                 # Pinia：auth / coin / search
├── utils/                  # 纯工具：format / page-cache / amap / clipboard / save-file / escape / …
├── styles/global.css       # 全局设计 token + 基础样式
├── tools/                  # UI 审计/吸附脚本
└── README.md               # 分层与 token 速查
```

### 前端分层依赖（只能向下）

```
main / App / router（装配层）
        ↓
views（页面）
        ↓
components（组件）
        ↓
stores（共享状态）
        ↓
api（请求）
        ↓
utils（纯工具）
styles/global.css（全局 token）
```

硬规则：

- 只允许向下依赖；`utils` 不得 import `api/stores/views`；页面之间不得互相 import。
- 业务请求只从 `api/index.js` 调，页面里不直接写 `axios`。
- 样式只写 `scoped`；全局 token 与跨页基础类只放 `styles/global.css`。
- 改完跑 `npm run audit:layers`，有反向依赖或循环依赖会失败。

### 关键页面

| 路由 | 页面 | 说明 |
|--|--|--|
| `/` | `home-view.vue` | 首页场景格、推荐、榜单 |
| `/search` | `search-view.vue` | 统一地图 + 附近推荐抽屉 + 搜索结果列表 |
| `/dish/:id`、`/station/:id`、`/canteen/:id` | 详情页 | 评分、点评、收藏、地图回链 |
| `/circle`、`/post/:id` | 社区 | 动态、评论、点赞 |
| `/ai` | `ai-view.vue` | 福宝对话、AI 专属顶栏 + 左侧边栏（新对话/历史/模型设置/福宝小屋）、底部单一大输入框；全局顶栏与页脚在本页隐藏；头像与全局悬浮入口同用福宝当前形象（装扮图，未装扮用初始形象 base.png） |
| `/pet` | `pet-view.vue` | 我的宠物：大舞台 + 主人/点亮信息 + 照顾卡（饱腹度、投喂、换装）+ 快捷入口（赚金币/福宝广场/陪聊）；隐藏页脚与全局悬浮 AI，操作区按 tabbar 高度让位 |
| `/pet-community` | `pet-community-view.vue` | 福宝广场：我的福宝卡 + 投喂榜 + 宠物网格；点任意福宝打开档案（等级/投喂/点亮/排名，可回小窝或看主人主页） |
| `/me`、`/user/:id` | 我的/他人主页 | 我的页：数据行 + 打卡/创作两主卡 + 固定工具 + 两页更多工具 + 点评/打卡/动态/手账四 Tab |
| `/admin/*` | `views/admin/` | 独立宽幅后台：看板/内容治理（审核+举报+内容+用户+词库五合一）/内容维护/AI/SSO |

### 请求流（读）

```
页面 onMounted → api_xxx.method()
  → api/http.js 注入 Bearer、解包 data
  → Nginx /api → Go app.go
  → middleware（可选/必须登录、限流）
  → handler 取参 → service 业务 → store 查询 MySQL
  → {code:0,msg:"ok",data} → 页面渲染
```

### 图片流

```
MinIO objectKey（如 cover/202610/xxx.jpg）
  → 前端 cover_url(key) → /img/cover/202610/xxx.jpg
  → Nginx location /img/ → minio:9000/dafu-images/
```

预设封面 `preset:xxx` 走 `/preset-cover/xxx.svg` 静态资源，属正常降级。

---

## 6. 数据模型最小集

| 表 | 关键字段 | 说明 |
|--|--|--|
| `user` | id / nickname / role / status / avatar_object_key | role=1 管理员；status 控制封禁/禁言 |
| `canteen` | id / type / lat / lng / avg_price / cover_object_key | type 0 校内食堂 / 1 永嘉 / 2 学生街 / 3 周边 |
| `station` | id / canteen_id / manager_id / status | 档口挂点位；负责人可发公告/回应 |
| `dish` | id / station_id / price / price_unit / is_estimated | 菜品；估算价有标记 |
| `review_dimension` | key / weight / applicable_types | 7 维评分配置，权重口味 1.5、包装 0.5 |
| `review` | id / user_id / subject_type / subject_id / dimension_scores / overall_score / status | 状态 0 已发布 / 1 待人工 / 2 已下架 / 3 已驳回 |
| `review_summary` | subject / review_count / rating_avg / dim_sums / histogram | 发布/处置即时重算 |
| `favorite` | user_id / subject_type / subject_id | 一人一对象一条 |
| `follow` | follower_id / followee_id | 关注/粉丝，互关判断 |
| `point_submit` | submit_type / payload / audit_status | 0 点位 / 1 档口 / 2 菜品 / 3 档口入驻 |
| `post` / `post_comment` / `post_like` | 动态 / 单层评论 / 点赞 | 社区 |
| `notification` | user_id / type / title / content / read | 审核/举报/禁言通知 |
| `ai_conversation` | user_id / question / answer / model | AI 留痕 |
| `task` / `task_claim` / `coin_transaction` | 任务 / 领取 / 金币流水 | `balance_after` 是余额真相源 |
| `pet` / `pet_dress` / `user_dress` / `feed_record` | 福宝 / 装扮 / 已购 / 喂食 | 宠物养成 |
| `fzu_account` | uid / user_id / password_hash / must_change | 演示 CAS 口令托管 |

> 默认 compose 使用旧链 `dafu`（`backend/sql/init.sql` 共 88 表，旧链在用约 30 张）。
> `data/db3/` 与 `backend/sql/db3_*` 是并行的 3.0 结构（78 表），不是默认运行链；不要混用。

---

## 7. 规范：写代码前必须知道的事

### 7.1 前端

- 一律 `<script setup>`；变量/函数/props 用 `snake_case`，与后端 SQL 字段对齐。
- 页面 `xxx-view.vue`；组件 kebab-case；单 view 超 800 行且能清晰切分才拆。
- 设计 token（Ant 思路）：
  - 间距 `--sp-hair/1…8` = 2/4/8/12/16/24/32/40/48px；页面大间距 `--space-*`。
  - 字号 12/14/16/20/24/30/38/46/56/68；行高按 Ant `(fontSize+8)/fontSize`。
  - 圆角 2/4/6/8/12/16/24 / pill / circle。
  - 控件高度 24/32/40/44/48；图标 16/20/24/32。
  - 页面左右 gutter 移动端 16px，桌面 24px；移动端断点 768px。
- 新代码的 `margin/padding/gap` 用 `--sp-*`，`font-size` 用 `--text-*`，
  按钮高度用 `--control-height-*`，图标用 `--icon-*`；临时例外用行内注释说明。
- 轻提示统一用 `ElMessage`：`App.vue` 的 `ElConfigProvider` 已配置 `offset/grouping/max`（多行堆叠、同文案合并、最多 4 条），
  样式只改 `global.css` 的 `.el-message`，不要再写 `top !important`；接口错误已在 `api/http.js` 统一弹提示并带 `toast_shown`，
  页面 catch 里用 `if (!e?.toast_shown)` 避免重复弹。
- 关键页面约定：
  - 地图 `/search` 是 fullbleed：移动端隐藏顶栏/页脚，底部「附近推荐」抽屉可拖。
  - `/me` 移动端隐藏顶栏/页脚；页面结构为主卡 + 固定常用工具 + 两页更多工具 + 四内容 Tab，手账是一级入口。
  - `/ai` 隐藏全局顶栏与页脚，采用 DeepSeek 式布局：专属顶栏（侧栏钮 + 福宝身份 + 「福宝小屋」胶囊 + 新对话）+ 左侧边栏（小屋卡片/新对话/历史/模型设置/返回首页）+ 底部单一大输入框；历史与模型设置不再占对话区按钮位。
  - `/ai` 与 `/pet` 共用 `utils/pet-face.js` 的表情状态机；宠物入口只在 AI 身份区，不在「我的」工具里重复。
  - `/pet` 以大舞台为第一视觉；饱腹度、投喂、换装集中在同一张照顾卡，快捷入口只保留赚金币/福宝广场/陪聊；页面隐藏页脚与全局悬浮 AI，矮屏下压缩舞台保证操作区不被 tabbar 遮住。
  - `/pet-community` 的宠物卡与投喂榜都可点开宠物档案；档案复用广场接口数据，打开时锁背景滚动，keep-alive 切走自动收起。
  - 悬浮 AI 包子默认在底部导航栏上方；除 tabbar 外可拖到任意区域（地图/抽屉/列表上方）；形象跟随福宝当前装扮，未装扮用初始形象。
  - 所有页面返回键统一 `.icircle`（40×40、无边框、纸底 + 浮影）；不要再写局部 `.back` 尺寸/描边，`<button>` 的默认边框已在全局样式清零。
- 提交前：`npm run lint`、`npm run build`、`npm run verify:ui`。

### 7.2 后端

- `handler` 薄、`service` 厚、`store` 只做存储；业务判断不写进路由。
- SQL 全部参数化；事务在 service 里开/提交/回滚；错误用统一业务码。
- 鉴权四档：公开 / `AuthOptional` / `AuthRequired` / `AdminRequired`；写操作再加限流。
- 响应字段 `snake_case`；时间 UTC ISO8601；DECIMAL 按列转 float64。
- 修改路由必须重新生成 OpenAPI；修改表结构必须加 migration + rollback。
- 不破坏与 Node 回退版的契约；新增能力优先只加 Go 版并在文档标注。

### 7.3 文档

- 接口先行：先改 `开发文档/03-接口文档.md`，再改代码；Go 版再生成 OpenAPI。
- 改表结构同步 `04-数据库设计.md`；改 UI 规范/token 同步 `13/14/15`。
- 测试结果写 `code/tests/report/`；不要手改历史报告，新增“复跑更新”说明。
- 文档里的历史数字（如 121 项）保留基线，但必须注明当前值（125 项）。

### 7.4 安全底线

- `.env*` 不入库；仓库里只保留 `.env.example`。默认演示口令在公网暴露前必须全部换掉。
- **keystore 绝不能公开**：`code/frontend/android/keystore.properties`、
  `code/app/keystore/dafushike.keystore` 含明文口令/私钥；丢失会导致已安装 App 无法升级。
- 生产绝不开启 `DEBUG=true`（验证码会回显 `debugCode`）。
- API Key 只走环境变量或加密存储；日志、截图、文档里不出现明文密钥。
- 上传校验类型/大小；图片 objectKey 不信任用户输入；不在前端暴露服务端密钥。

---

## 8. 从零启动（Docker 一条命令）

前置：Docker Desktop + Compose；本地开发才需要 Node ≥18；Docker 构建不需要本机 Go。

```bash
cd code
cp .env.example .env      # Windows: copy .env.example .env
# 编辑 .env：至少换 DB_PASSWORD / MINIO_PASSWORD / JWT_SECRET；生产设 DEBUG=false
DOCKER_BUILDKIT=0 docker compose up -d --build
docker compose ps
```

> Windows 中文路径下建议 `DOCKER_BUILDKIT=0`，legacy builder 更稳。

访问：

- 前台/后台：<http://localhost:8095>
- API 健康检查：<http://localhost:3000/api/health>（仅绑定 127.0.0.1）
- MinIO 控制台：容器内 9001，默认未映射到宿主

首次启动 1–2 分钟：自动建表、载入种子、补齐封面到 MinIO。
演示账号与公网暴露加固项见根目录 [README.md](README.md)「演示账号」「局域网 / 公网访问」。

### 8.1 改完代码怎么跑测试

```bash
# 前端静态规范 + UI token + 分层
cd code/frontend
npm run verify:ui
npm run build

# 后端 Go 校验（Docker 内或本机 Go）
cd ../go-backend
bash scripts/verify.sh

# 自动化测试（需 compose 服务健康 + 后端 DEBUG=true 读验证码明文）
cd ../tests
bash run-all.sh                  # 一键全量：接口/并发/UI/验收 + 单元层 → report/report.html、report.json、SUMMARY.md
bash run-all.sh --fast           # 跳过 e2e-verify 与 rounds-10
node full-smoke.mjs              # 全量接口冒烟 125 项
node api-integration.test.mjs    # 业务闭环集成 37 项
node api-negative.test.mjs       # 异常路径与安全 40 项（401/403/404/409/422 + SQL 注入/XSS/上传/泄露）
node concurrency.test.mjs        # 并发 / 幂等 / 余额一致性 12 项（12 并发）
node ui-smoke.test.mjs           # Playwright UI 冒烟 10 项（桌面 1280 / 移动 390 / 平板 768，失败截图+trace）
node e2e-verify.test.mjs         # 端到端验收 + 三视口 11 项
node rounds-10-acceptance.test.mjs # 十轮全量验收 107 项（需 dafu-seed 镜像做全新安装验证）
node report.mjs                  # 只重跑单元层（go test / node --test / vitest）并汇总报告
```

测试计划（被测对象梳理 / 范围 / 用例表 / 缺陷清单 / DoD）：`code/tests/test-plan.md`；
本次发现并修复的 5 个真实缺陷（并发喂食死锁、任务金币超发、评价/动态点赞并发 500/409、已拥有装扮再次穿戴 409）：`code/tests/report/bugs-found.md`。

最近一次基线（2026-12-18）：`verify:ui` 0 违规；单元 Go 111 / Node 27 / 前端 63；接口 full-smoke 125/125、api-integration 37/37、api-negative 46/46、并发 12/12；UI ui-smoke 10/10、e2e-verify 11/11；rounds-10 107/107（数字以 `code/tests/report/SUMMARY.md` 为准）。

### 8.2 常见起不来

| 现象 | 先查 |
|--|--|
| 8095 打不开 | `docker compose ps`；frontend 是否 healthy；`docker logs dafu-frontend` |
| 接口 502/404 | 后端是否 healthy；Nginx `/api` 反代；`docker logs dafu-backend` |
| 图片裂图 | `/img/...` 是否 200；MinIO 容器；生产由 Nginx 直连，开发 Vite 代理到后端会 404（正常差异） |
| 地图空白 | 高德栅格瓦片是否可达（`components/tile-map.vue`）；离线回退图 `/assets/bg/ai-map.jpg` |
| 登录一直验证码错 | `DEBUG=false` 时验证码需人工识别；联调可临时 `DEBUG=true`，用完改回 |
| 中文乱码 | 确认 `init.sql` 头部 `SET NAMES utf8mb4`；旧库执行 `009_fix_mojibake.sql` |
| Docker 构建崩 | 中文路径用 `DOCKER_BUILDKIT=0`；清理 BuildKit 缓存后重试 |

---

## 9. 想改什么，从哪下手

| 目标 | 入口 |
|--|--|
| 加一个接口 | `go-backend/internal/app/app.go` + `handler/` + `service/`；同步 03 文档 + OpenAPI + 测试 |
| 加一个页面 | `frontend/src/views/xxx-view.vue` + `router/index.js`；需要复用先抽 `components/` |
| 改评分维度 | 管理后台「内容维护 → 评分维度」（表驱动），不改代码 |
| 改 UI 间距/字号/颜色 | `frontend/src/styles/global.css` 的 token；不要散落硬编码 |
| 改数据库 | `backend/sql/migration/0XX_*.sql` + 同名 rollback；同步 `04-数据库设计.md` |
| 改 AI 供应商 | 管理后台「AI 供应商管理」或 `service/ai.go`；密钥只走环境变量/加密存储 |
| 改地图点位 | 管理后台内容维护（坐标拖拽即存）；前端 `search-view.vue` / `tile-map.vue` |
| 改部署 | `code/docker-compose.yml`、`code/frontend/nginx.conf`、`code/deploy/` |

---

## 10. AI Agent 工作协议（重要）

### 10.1 开工前必须读

1. 本文 `AGENTS.md`；
2. `开发文档/02-架构总览.md`（运行时与分层）；
3. `开发文档/03-接口文档.md` + `code/go-backend/api/openapi.yaml`（接口口径）；
4. `开发文档/05-前端架构.md`、`开发文档/07-前端开发规范.md`、`code/frontend/src/README.md`；
5. `code/go-backend/README.md`（Go 分层、命令、契约兼容点）；
6. 涉及 UI 时读 `开发文档/15-完整设计Token规则.md`。

### 10.2 动手前

- 先搜索/阅读相关文件，不要凭记忆改；不假设目录或接口存在。
- 多文件/跨层改动先列计划；确认影响面（前端、Go、Node 回退、文档、测试）。
- 不修改生成物（`dist/`、`node_modules/`、`openapi.yaml` 只能由脚本生成、`backups/`）。
- 不删除或覆盖用户数据；不执行破坏性 SQL；不把密钥写入文件或日志。
- 遇到文档冲突，按本文开头的优先级处理，并在改动后同步文档。

### 10.3 完成定义（Definition of Done）

一个改动只有同时满足以下条件才算完成：

- [ ] 功能行为符合需求，未破坏既有契约；
- [ ] `npm run lint` / `npm run build` 通过；
- [ ] UI 改动通过 `npm run verify:ui`（0 违规）；
- [ ] 后端改动通过 `bash scripts/verify.sh`；
- [ ] 相关测试通过：至少 `full-smoke`；涉及核心流程加 `api-integration` / `e2e-verify`；
- [ ] 新增/修改接口已同步 03 文档与 OpenAPI；新增表已加 migration/rollback；
- [ ] 关键页面有截图或浏览器实测记录；
- [ ] 部署到 8095 后复验（不是只跑本地 dev）；
- [ ] 文档中的数字、路径、命令与实际一致。

### 10.4 禁止事项

- 不把 `.env`、keystore、API Key、数据库密码写入仓库或聊天记录；
- 不在生产开启 `DEBUG`；
- 不用 `git push --force` 覆盖他人工作；不擅自改默认分支；
- 不为了“通过测试”删除/跳过测试或放宽断言；
- 不把 Node 回退版当默认后端加新功能；
- 不在 `/admin` 前台壳里重复挂顶栏/tabbar（后台是独立布局）。

---

## 11. 交付检查清单

### 11.1 功能与质量

- [ ] `docker compose ps` 六容器 healthy；
- [ ] 8095 首页/地图/搜索/详情/社区/AI/我的/后台可打开；
- [ ] `/api/health` 200；
- [ ] `verify:ui` 0 违规；`lint` / `build` 通过；
- [ ] `full-smoke` 124/124、`api-integration` 37/37、`e2e-verify` 11/11；
- [ ] 关键页面移动端 390 / 平板 768 / 桌面 1280 无横向溢出、无 JS 报错；
- [ ] 地图图片、封面、头像正常；悬浮 AI 不遮挡底部导航；
- [ ] OpenAPI 202 条与 03 文档口径一致。

### 11.2 安全与部署

- [ ] `.env` 已按 `.env.example` 配置，默认弱口令全部替换；
- [ ] `DEBUG=false`；
- [ ] `JWT_SECRET` 为强随机串；
- [ ] `keystore`、`.env*` 未入库、未随交付包公开；
- [ ] 高德 key 域名白名单包含实际访问域名；
- [ ] 公网隧道/固定域名按 `deploy/deploy.md` 加固；
- [ ] 备份/回滚脚本可用（数据库迁移、旧镜像）。

### 11.3 已知边界（诚实说明）

- AI 真实厂商调用需要自备 Key；无 Key 时走规则推荐降级，属预期行为。
- FZU CAS 真实模式需要校方 service 白名单；当前演示桩可完整走通协议。
- Capacitor 安卓真机未接入自动化：返回键与原生插件（Clipboard/Filesystem/Share）用 Playwright + 真实 `native-bridge.js` 模拟原生桥验证；keystore 丢失会导致升级包不可用。
- 安卓包不入交付 zip（`*.apk` 已排除）：源码与原生工程在 `code/frontend/android/`，按 `code/docs/Capacitor打包APK说明.md` 自建（当前版本 1.0.11 / versionCode 112）；适配见变更记录 19/20。
- `开发文档/10-全量功能测试报告.md` 的 121 项是 2026-12-09 历史基线；
  当前脚本 125 项，顶部已注明复跑结果。
- `开发文档/03-接口文档.md` 是业务清单；机器可读的 202 条以 OpenAPI 为准。

---

## 12. 文档索引（按需深入）

| 想知道 | 看 |
|--|--|
| 第一次跑起来 | `开发文档/01-快速上手.md` |
| 团队成员 / GitHub / 邮箱 / 分工 | `TEAM.md` |
| 整体架构/请求流 | `开发文档/02-架构总览.md` |
| 202 个接口 | `开发文档/03-接口文档.md` + `code/go-backend/api/openapi.yaml` |
| 数据库表/评分算法 | `开发文档/04-数据库设计.md` |
| 前端路由/目录/分层 | `开发文档/05-前端架构.md` + `code/frontend/src/README.md` |
| 后端编码规范 | `开发文档/06-后端开发规范.md` |
| 前端编码规范 | `开发文档/07-前端开发规范.md` |
| 常见坑 | `开发文档/08-常见坑与排查.md` |
| 真实请求/响应示例 | `开发文档/09-接口示例速查.md` |
| 测试结果与真 bug | `开发文档/10-全量功能测试报告.md` |
| 间距/字号/圆角/控件/图标 token | `开发文档/12`、`13`、`14`、`15` |
| 关注粉丝与用户搜索（历史变更） | `开发文档/变更记录/16-关注粉丝与用户搜索.md` |
| AI 页界面精简与悬浮入口（历史变更） | `开发文档/变更记录/17-AI助手页界面精简.md` |
| 宠物广场与宠物页优化（历史变更） | `开发文档/变更记录/18-宠物广场与宠物页优化.md` |
| Android 返回键修复（历史变更） | `开发文档/变更记录/19-Android返回键修复.md` |
| Android 移动端适配（历史变更） | `开发文档/变更记录/20-Android移动端适配.md` |
| Go 后端差分与测试 | `code/go-backend/README.md` |
| 部署/公网/离线包 | `code/deploy/deploy.md` |
| 规范来源 | `规范参考/README.md` |

---

## 13. 术语表

| 术语 | 含义 |
|--|--|
| 点位 / canteen | 食堂、商圈、学生街、周边商户的统称，四类型 `canteen.type` 0–3 |
| 档口 / station | 点位内的具体窗口/门店 |
| 菜品 / dish | 档口下的具体菜 |
| 评价 / review | 多维评分 + 文字 + 图片，带审核状态机 |
| 想吃 / favorite | 收藏，一人一对象一条 |
| 福宝 | AI 助手与宠物形象 |
| 机审 | DFA 敏感词命中：1 级替换直发，2/3 级转人工 |
| 点位提交 / point_submit | 学生众包提交新点位/档口/菜品，后台审核 |
| fullbleed | 满屏页（地图 `/search`），移动端隐藏顶栏/页脚 |
| token | `styles/global.css` 中的设计变量（间距/字号/颜色等） |
| Node 回退版 | `code/backend`，契约对照用，不是默认后端 |

---

> **最后更新**：2026-12-16
> **维护约定**：代码结构、默认后端、端口、测试数量、交付边界发生变化时，先改本文，
> 再改对应专题文档；本文是所有人（和 AI）进入项目的第一个文件。
