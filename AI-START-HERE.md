# AI 接手指南 · 从 0 读懂大福食刻

> 给第一次打开这个交付包的 AI Agent（或新接手的人）。
> 目标：10 分钟建立完整心智模型，知道**项目是什么、代码在哪、规范是什么、怎么跑、怎么验、怎么继续改**。
>
> 本文件是「快速入口」；`AGENTS.md` 是「全景手册」（528 行，更细）；
> `开发文档/01–15` 是「通用规范与基线」（改动前必须遵守）；
> `开发文档/变更记录/16–20` 是「单次功能落地记录」（非规范，只用于追溯）。
>
> **口径优先级**：当前代码 > `code/go-backend/api/openapi.yaml` > `开发文档/03-接口文档.md` > `开发文档/10-全量功能测试报告.md`。
> 文档与代码不一致时以代码为准，并在改动后顺手修文档。

---

## 1. 30 秒认识项目

**大福食刻 DAFU MOMENT**：福州大学校园就餐点评平台（团队「知食份子」）。
学生查食堂/档口/菜品 → 看多维评分与真实点评 → 收藏想吃 → 写点评/打卡/社区动态；
附带 AI 助手「福宝」、成长任务与宠物、点位众包提交、管理后台。
**纯内容平台，不做外卖、下单、支付。**

核心业务四层：

```
点位 canteen（食堂/商圈/学生街/周边）
  └── 档口 station
        └── 菜品 dish
              └── 评价 review（多维评分 + 图片 + 状态机）
```

外加：`user`、`favorite`、`follow`、`post`、`notification`、`point_submit`、`ai_conversation`、`task`/`coin_transaction`、`pet` 等。

---

## 2. 先读这 5 个文件（按顺序）

| 顺序 | 文件 | 读什么 |
|--|--|--|
| 1 | 本文件 `AI-START-HERE.md` | 全景 + 硬规则 + 继续工作流程 |
| 2 | `AGENTS.md` | 代码地图、请求流、数据模型、启动/测试、交付清单 |
| 3 | `开发文档/15-完整设计Token规则.md` | UI 数值规范（间距/字号/行高/圆角/控件/图标），改前端必读 |
| 4 | `开发文档/05-前端架构.md` + `开发文档/07-前端开发规范.md` | 前端分层、组件写法、命名、样式规则 |
| 5 | `开发文档/06-后端开发规范.md` + `code/go-backend/README.md` | 后端分层、SQL、鉴权、错误码、Go 验证命令 |

按任务再查：接口看 `开发文档/03-接口文档.md` / `openapi.yaml` / `09-接口示例速查.md`；
数据库看 `开发文档/04-数据库设计.md`；踩坑看 `开发文档/08-常见坑与排查.md`；
测试看 `开发文档/10-全量功能测试报告.md`；部署看 `code/deploy/deploy.md`；
安卓打包看 `code/docs/Capacitor打包APK说明.md`；近期改动看 `开发文档/变更记录/16–20`。

---

## 3. 当前状态快照（2026-12-16）

| 项 | 值 |
|--|--|
| 默认后端 | **Go**：`code/go-backend`（`net/http`，202 条路由，compose 内监听 3000） |
| 回退后端 | Node/Express：`code/backend`（契约对照保留，**不要加新功能**；`code/docker-compose.node.yml` 回退） |
| 前端 | Vue 3 `<script setup>` + Element Plus + Pinia + Vue Router 4 + Vite 5 |
| 地图 | 自绘瓦片组件 `src/components/tile-map.vue`（高德栅格底图直连，无需 JS Key）；`utils/amap.js` 只剩点位落点数据 |
| 存储 | MySQL 8（手写 SQL 无 ORM）+ Redis（限流/缓存）+ MinIO（图床） |
| 容器 | `code/docker-compose.yml`：mysql / redis / minio / matting / backend / frontend，对外 **8095** |
| 数据库 | `backend/sql/init.sql` 建 **88 张表**（旧链在用约 30 张；其余为 3.0 设计基线，**不要删**） |
| 前端规模 | 38 个前台页面 + 5 个后台页面（`views/admin/` 另有 `admin-layout.vue` 布局）+ 20 个组件；45 个顶层路由 + 5 个后台页面路由（另有旧地址重定向）；Pinia：`auth`/`coin`/`search`；`utils/` 14 个 |
| 测试 | 自动化测试体系见 `code/tests/test-plan.md`：单元（Go 111 / Node 27 / 前端 vitest 63）+ 接口（full-smoke 125 / api-integration 37 / api-negative 46）+ 并发 12 + UI（ui-smoke 10 / e2e-verify 11）+ rounds-10 107；一键 `bash code/tests/run-all.sh` → 报告 `code/tests/report/report.html`、`SUMMARY.md` |
| UI 自检 | `cd code/frontend && npm run verify:ui`（stylelint + 间距/字号/行高/圆角/控件/图标/分层 7 项审计） |
| 安卓包 | **不入 zip**；源码与原生工程在 `code/frontend/android/`，按 `交付说明.md` 第七节自建（当前版本 1.0.11 / versionCode 112） |
| 离线部署包 | `code/deploy/`：`images/dafu-images.tar`（0.93 GB，7 镜像）+ `sql/init.sql` + 25 个迁移 + `load-and-up.sh`/`upgrade.sh`/`migrate.sh`/`build-and-pack.ps1` + `.env.example` |
| 交付 zip | `大福食刻-交付包.zip` 在上一级目录；**不含** `.env`、keystore、`*.apk`、`code/deploy/images/`（Docker 镜像包）、`node_modules`、`dist`、`build`、`backups`、`tmp-*` |
| git 仓库 | 本地已初始化：`origin` = <https://github.com/Zviolin/Dafu-Moment.git>，`main` 以上游 `main` 为基线，按成员分阶段提交并合并；成员分支 `feat/lch-data`、`feat/zwl-backend`、`feat/wyf-frontend`、`feat/fyx-admin`、`feat/lqy-pet-ai`、`feat/zwl-tests`、`feat/zwl-deploy`；成员配置见 `TEAM.md` / `tools/git-setup.ps1`，路径归属见 `.github/CODEOWNERS` |

---

## 4. 代码地图（最短路径）

```
大福食刻/
├── AI-START-HERE.md      ← 本文件
├── AGENTS.md             ← 全景手册
├── README.md             ← 功能/账号/部署说明
├── TEAM.md               ← 团队成员、GitHub/邮箱与分工（谁负责哪块代码）
├── 交付说明.md            ← 新设备怎么跑、怎么打 APK
├── 开发文档/              ← 01–15 规范与基线；变更记录/ 16–20
├── 规范参考/              ← Ant Design / Airbnb JS / Feature-Sliced / Go 摘要卡片
└── code/
    ├── docker-compose.yml / docker-compose.node.yml
    ├── go-backend/       ← 默认后端
    │   ├── cmd/server/main.go       入口：配置 → DB/Redis/MinIO → 路由 → 调度 → 优雅关闭
    │   ├── internal/app/app.go      202 条路由总表（先看这里找域）
    │   ├── internal/handler/        14 个薄处理器
    │   ├── internal/service/        32 个业务服务
    │   ├── internal/store/          mysql / redis / minio（含封面自愈 SeedCovers）
    │   ├── internal/middleware/     四档鉴权 + 限流
    │   ├── internal/pkg/            response / captcha / dfa / imagehash / secretbox / schema
    │   ├── assets/covers/           165 张内置封面/门店图（go:embed，启动自愈到 MinIO）
    │   └── api/openapi.yaml         202 条 OpenAPI（scripts/gen_openapi.go 生成）
    ├── backend/          ← Node 回退版（routes/index.js + services/*.js + seed-cli.js）
    ├── frontend/
    │   ├── src/          ← 见下
    │   ├── android/      ← Capacitor 原生工程（补回自源仓库；build/assets 不入 zip）
    │   ├── capacitor.config.json / nginx.conf / Dockerfile
    │   └── tools/        ← UI 审计与吸附脚本
    ├── app/              ← APK + keystore（keystore 不入 zip）
    ├── deploy/           ← 离线部署包与脚本
    ├── tests/            ← 冒烟/集成/E2E/验收 + archive/ 历史走查
    ├── matting/          ← U2Net 抠图服务
    ├── data/ docs/ tools/ sql/ client/ admin/
    └── backups/          ← UI 改造前快照（只读，不入 zip）
```

前端 `src/` 分层（只能向下依赖，`npm run audit:layers` 自动检查）：

```
main.js / App.vue / router（装配层）
  → views（页面）→ components（组件）→ stores（状态）→ api（请求）→ utils（纯工具）
styles/global.css（全局 token）
```

关键文件：
- 路由表：`code/frontend/src/router/index.js`（含 `/ai`、`/pet`、`/me`、`/search` 等 meta 配置）
- 请求封装：`src/api/http.js`（JWT 注入、`{code,msg,data}` 解包、错误统一 toast + `toast_shown`）
- 全局壳：`src/App.vue`（顶栏/tabbar/页脚/悬浮 AI/通知抽屉/搜索弹窗/ElConfigProvider）
- 设计 token：`src/styles/global.css`（`--sp-*`/`--space-*`/`--text-*`/`--radius-*`/`--control-height-*`/`--icon-*`）
- 安卓适配工具：`src/utils/clipboard.js`（复制）、`src/utils/save-file.js`（保存/分享文件）、`src/utils/asset-base.js`（`abs_url`/`site_url`/资源改写）、`src/plugins/native-back.js`（返回键 + 外链接管）

---

## 5. 硬规则（违反会直接翻车）

### 5.1 安全底线
- `.env*` 不入库，只保留 `.env.example`；默认演示口令（`admin/admin123`、`zhangwl/123456`、`FZU521`）**公网暴露前必须全部换掉**。
- **keystore 绝不能公开**：`code/frontend/android/keystore.properties`、`code/app/keystore/dafushike.keystore` 含明文口令/私钥；交付 zip 已排除，需要时从原目录取；丢失会导致已安装 App 无法升级。
- 生产绝不开启 `DEBUG=true`（验证码接口会回显 `debugCode`）。
- API Key 只走环境变量或加密存储；日志、截图、文档、聊天里都不出现明文密钥。
- SQL 必须参数化；不信任前端传入的 objectKey / 路径；不执行破坏性 SQL、不删用户数据。

### 5.2 前端
- 一律 `<script setup>`；变量/函数/props 用 `snake_case`。
- 新代码间距用 `--sp-*`，字号用 `--text-*`，圆角 `--radius-*`，按钮高度 `--control-height-*`，图标 `--icon-*`；临时例外写行内注释。
- 样式只写 `scoped`；全局 token 与跨页基础类只放 `styles/global.css`。
- 请求只走 `api/index.js`；`utils` 不得 import 上层；页面之间不互相 import。
- 返回键统一 `.icircle`（40×40 无边框）；轻提示统一 `ElMessage`（多行堆叠/同文案合并/最多 4 条，不要再写 `top !important`）；接口错误已由 `http.js` 弹过，页面 catch 用 `if (!e?.toast_shown)`。
- 页面根元素之前不要写 HTML 注释（`<transition mode="out-in">` 需要单根）。
- 改完必跑：`npm run lint`、`npm run build`、`npm run verify:ui`（0 违规才算过）。

### 5.3 后端
- `handler` 薄 / `service` 厚 / `store` 只做存储；业务判断不写进路由。
- 鉴权四档：公开 / `AuthOptional` / `AuthRequired` / `AdminRequired`；写操作加限流。
- 字段 `snake_case`；时间 UTC ISO8601；错误用统一业务码（`40001/40101/40301/40302/40401/40402/42901/50001/50301`）。
- 改路由必须重新生成 `api/openapi.yaml` 并同步 `开发文档/03-接口文档.md`；改表必须加 migration + rollback 并同步 `04-数据库设计.md`。
- Node 回退版只对照契约，不加新功能；Go 版改完跑 `bash scripts/verify.sh`（gofmt → build → vet → test）。

### 5.4 安卓（Capacitor）
- 页面源是 `https://localhost`：接口走 `VITE_API_BASE`；`<img src>` 的 `/img/`、`/preset-cover/` 由 `asset-base.js` 改写；**内联样式 `url()` 和分享链接不会自动改写**，必须用 `abs_url()` / `site_url()`。
- 保存/导出文件走 `save_blob()`（原生写缓存 → 系统分享）；复制走 `copy_text()`（原生 Clipboard → Web 兜底）。
- 画布用到的线上图片必须 `crossOrigin='anonymous'`，否则 canvas 被污染无法导出。
- 返回键处理在 `src/plugins/native-back.js`：Element Plus 弹层 → 自定义遮罩 → 路由返回 → 根入口二次确认退出。
- 发版：改 `android/app/build.gradle` 的 `versionCode`(+1)/`versionName` → 注入 3 个 `VITE_*` 环境变量构建 → `npx cap sync android` → `gradlew assembleRelease`。

---

## 6. 跑起来 & 验证

### 6.1 一键启动（Docker）
```bash
cd code
cp .env.example .env        # 至少改 DB_PASSWORD / MINIO_PASSWORD / JWT_SECRET；生产 DEBUG=false
docker compose up -d --build
# 访问 http://localhost:8095 ；健康检查 http://localhost:3000/api/health
```
Windows 中文路径构建建议 `DOCKER_BUILDKIT=0`。首次 1–2 分钟自动建表/种子/封面自愈。

### 6.2 改完代码的验证清单
```bash
# 前端
cd code/frontend && npm run lint && npm run build && npm run verify:ui
# 后端（Go）
cd code/go-backend && bash scripts/verify.sh
# 自动化测试（需服务健康 + 后端 DEBUG=true 读验证码明文；一键全量 → 统一报告）
cd code/tests && bash run-all.sh            # 接口/并发/UI/验收 + 单元层 → report/report.html、SUMMARY.md
cd code/tests && bash run-all.sh --fast     # 跳过 e2e-verify 与 rounds-10（约 3 分钟）
cd code/tests && npx vitest run             # 前端纯工具单测（63 条，离线）
cd code/go-backend && go test -count=1 ./...  # Go 单测（111 条，离线）
```
测试计划/用例表/缺陷清单：`code/tests/test-plan.md`、`code/tests/report/bugs-found.md`。
本地没有 Docker 时，`code/tests` 的 Playwright 脚本可配合 `npx vite preview` 跑构建产物（参见变更记录 19/20 的模拟原生桥做法）。

### 6.3 离线部署（服务器不联网）
```bash
cd code/deploy
cp .env.example .env
sha256sum -c images/SHA256SUMS.txt
bash load-and-up.sh      # 校验 → 加载 → 启动 → 种子（空库）→ 迁移 → 健康检查
# 已有数据卷升级：bash upgrade.sh（不跑种子）
```

---

## 7. 想继续改，从哪下手

| 目标 | 入口 |
|--|--|
| 加一个接口 | `go-backend/internal/app/app.go` 注册 → `handler/` 取参 → `service/` 业务 → 同步 `03-接口文档.md` + 重新生成 OpenAPI + 补测试 |
| 加一个页面 | `frontend/src/views/xxx-view.vue` + `router/index.js`；复用先抽 `components/` |
| 改 UI 间距/字号/颜色 | 只改 `styles/global.css` 的 token 或页面 scoped 样式；跑 `verify:ui` |
| 改数据库 | `backend/sql/migration/0XX_*.sql` + 同名 rollback；同步 `04-数据库设计.md` |
| 改 AI 供应商/模型 | 管理后台「AI 供应商管理」或 `service/ai.go`；密钥只走环境变量/加密存储 |
| 改地图点位 | 管理后台内容维护（拖拽坐标即存）；前端 `search-view.vue` / `tile-map.vue` |
| 改宠物 / AI 页 | `views/pet-view.vue`、`pet-community-view.vue`、`ai-view.vue`、`utils/pet-face.js`、`utils/pet-look.js` |
| 改部署 | `code/docker-compose.yml`、`frontend/nginx.conf`、`code/deploy/`（改完跑 `build-and-pack.ps1` 重打镜像包） |
| 发安卓包 | 见 5.4；产物复制到 `code/app/DaFuShiKe-Capacitor-vX.Y.Z.apk` |

**完成定义（DoD）**：功能符合需求且不破坏契约 → lint/build/verify:ui 通过 → Go verify 通过 → 相关测试通过 → 接口/表结构文档同步 → 关键页面有实测/截图 → 部署到 8095 复验 → 文档数字与路径一致。

**记录约定**：单次功能/页面改动写成 `开发文档/变更记录/NN-标题.md`，并在 `变更记录/README.md` 与 `AGENTS.md` 文档索引各加一行；通用规范变更才改 `01–15`。

---

## 8. 常见坑速查（详见 `开发文档/08-常见坑与排查.md`）

| 现象 | 先查 |
|--|--|
| 8095 打不开 | `docker compose ps`；frontend 是否 healthy；`docker logs dafu-frontend` |
| 接口 502 | 后端是否 healthy；重建 backend 后 Nginx 上游 IP 变了 → `docker compose restart frontend` |
| 图片裂图 | `/img/...` 是否 200；MinIO 容器；本地 Vite 代理 `/img` 到 Node 后端可能 404（生产由 Nginx 直连） |
| 地图空白 | `webrd0x.is.autonavi.com` 瓦片是否可达；`components/tile-map.vue`；离线回退图 `/assets/bg/ai-map.jpg` |
| 登录验证码错 | `DEBUG=false` 需人工识别；联调可临时 `DEBUG=true`，用完改回 |
| 前端构建失败 | `node_modules` 是否 `npm ci`；中文路径 `DOCKER_BUILDKIT=0` |
| 安卓内接口失败 | 构建时是否注入 `VITE_API_BASE` / `VITE_ASSET_BASE` / `VITE_SITE_ORIGIN` |
| 安卓内图片/手账背景 404 | 是否用了 `abs_url()` / `cover_url()`；是否漏了 `crossOrigin` |
| 新增页面样式审计失败 | 用 `--sp-*`/`--text-*`/`--radius-*`/`--control-height-*`/`--icon-*`，不要写裸 px |

---

## 9. 已知边界（诚实说明）

- AI 真实厂商调用需要自备 Key；无 Key 时走规则推荐降级，属预期行为。
- FZU CAS 真实模式需要校方 service 白名单；当前演示桩可完整走通协议。
- Capacitor 安卓真机未接入自动化：v1.0.10/1.0.11 的返回键与原生插件适配为「Playwright + 真实 native-bridge.js 模拟原生桥」验证，未在实机点按。
- `开发文档/10-全量功能测试报告.md` 的 121 项是 2026-12-09 历史基线，当前脚本 125 项，顶部已注明复跑结果。
- `开发文档/03-接口文档.md` 是业务清单；机器可读的 202 条以 `openapi.yaml` 为准。
- 交付 zip 不含 `.env`、keystore、`*.apk`、`code/deploy/images/`、`node_modules`、`dist`、`android/app/build`、`backups`、根目录 `tmp-*`；APK 与镜像包按 `交付说明.md` / `code/deploy/deploy.md` 重建。

---

> 维护约定：项目结构、默认后端、端口、路由/表/页面数量、交付边界、测试基线发生变化时，先更新本文件与 `AGENTS.md`，再改专题文档。
> 最后更新：2026-12-16
