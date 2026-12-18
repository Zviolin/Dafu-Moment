# 测试计划 · 大福食刻 DAFU MOMENT

> 对应《05-测试规范与全流程》第 0 步「被测对象梳理」与第 4 节「标准输出目录树」。
> 本文件是 `code/tests/` 的测试范围清单与用例索引；口径以当前代码为准（Go 后端为默认，Node 版为回退对照）。

---

## 0. 被测对象梳理（8 项输入）

| # | 信息 | 本项目的值 | 来源 |
|--|--|--|--|
| 1 | 语言与框架 | 后端 **Go 1.22**（默认，`code/go-backend`，net/http ServeMux + MySQL/Redis/MinIO）；Node 20 Express 回退版（`code/backend`）；前端 **Vue 3.4 + Vite 5 + Element Plus + Pinia**（`code/frontend`）；抠图微服务 Python FastAPI（`code/matting`，非主链测试对象） | `go.mod`、`package.json` |
| 2 | 启动方式与端口 | `cd code && docker compose up -d`（六容器：mysql 3306 / redis 6379 / minio 9000 / matting 8000 / backend 3000 / frontend 8095）。测试入口 `http://localhost:8095`（Nginx 反代 `/api` 与 `/img`），Go 后端直连 `http://127.0.0.1:3000` | `docker-compose.yml`、`frontend/nginx.conf` |
| 3 | 核心接口清单 | 202 条路由（`internal/app/app.go`；机器可读 `api/openapi.yaml`；业务清单 `开发文档/03-接口文档.md`） | `app.go`、`openapi.yaml` |
| 4 | 鉴权方式 | JWT（`Authorization: Bearer <token>`，HS256，7 天）；四档：公开 / `AuthOptional` / `AuthRequired`(WriteRequired 封禁禁言) / `AdminRequired`(role=1) | `internal/middleware/auth.go` |
| 5 | 测试环境 | 本地 Docker Compose；MySQL 库 `dafu`（88 表）；独立验证库 `dafu_verify` 用于全新安装验证；**后端需 `DEBUG=true`**（验证码接口回显 `debugCode`，仅测试/联调） | `docker-compose.yml`、`go-backend/internal/handler/auth.go` |
| 6 | 核心业务闭环 | ① 注册/登录（验证码+JWT）→ 浏览点位/档口/菜品 → 发多维点评 → 聚合评分刷新；② 签到 → 领道具 → 喂食 → 领任务金币 → 买/穿装扮；③ 社区发动态 → 点赞/评论/关注；④ 管理端审核（机审 1/2/3 级词）与处置；⑤ AI 提问（无 Key 走降级规则推荐） | `service/*.go`、`开发文档/02-架构总览.md` |
| 7 | 已有测试 | `full-smoke.mjs`(125) / `api-integration.test.mjs`(37) / `e2e-verify.test.mjs`(11) / `rounds-10-acceptance.test.mjs`(107) / `verify-consolidation.mjs`；Go 单测 8 条；Node `backend/test/unit.test.js` 27 条；前端 `npm run verify:ui` | `code/tests/`、`go-backend/` |
| 8 | 测试账号 / 种子 | 演示账号 `admin/admin123`（管理员）、`zhangwl/123456`（学生）——仅演示用，可用 `DAFU_ADMIN_PASSWORD` / `DAFU_STUDENT_PASSWORD` 覆盖；其余账号测试**自注册**（`it_<随机后缀>`）并结束清理 | `backend/src/seed/seed.js` |

> 启动命令：`cd code && docker compose up -d`；若需跑依赖 `debugCode` 的用例，确认 `dafu-backend` 容器环境 `DEBUG=true`（`docker inspect dafu-backend --format '{{range .Config.Env}}{{println .}}{{end}}' | grep DEBUG`）。
> 全新安装验证依赖 `dafu-seed:v1.0-alpha` 镜像（Go 后端镜像只含二进制、不含 Node 种子脚本）。

---

## 1. 测试范围

### 1.1 纳入范围

| 模块 | 内容 | 主要测试层 |
|--|--|--|
| 认证 AUTH | 验证码、注册、登录、JWT 校验、密码错误、验证码一次性 | API 负向 / 并发 / UI 登录流程 |
| 内容 CONTENT | 点位/档口/菜品/分类/搜索/推荐/榜单/筛选 | full-smoke、api-integration、UI 搜索/地图/详情 |
| 点评 REVIEW | 多维评分校验（必填齐/禁填拒/1-5 整数）、机审分流（1 打码 / 2 转人工）、重复点评、点赞/投票、删除回落 | API 负向、并发、rounds-10 |
| 社交 SOCIAL | 动态发布/校验、评论、点赞 toggle、关注/取关、越权 | API 负向、并发、UI 社区 |
| 用户数据 USER | 收藏/分组、打卡、签到、草稿、手账、任务、宠物、AI 助手、举报、点位提交、隐私导出删除 | API 负向、并发、rounds-10 |
| 管理端 ADMIN | 看板、审核、敏感词、内容维护、权限 403 | API 负向、UI 后台、rounds-10 |
| 安全 SEC | SQL 注入、XSS 纯文本、上传类型/大小、敏感信息泄露、越权 | API 负向 |
| 前端纯逻辑 | format / filter-groups / pet-face / pet-dress-unlock / storage / asset-base / page-cache | 单元（vitest） |
| 后端纯逻辑 | response 信封、dfa 词库、imagehash、secretbox、config、pagination、handler helper、service 纯函数、push 调度、推荐位 | 单元（go test） |
| 界面 UI | 首页、登录、搜索、地图、详情、社区、我的/宠物/AI、管理后台、移动 390、平板 768 | Playwright UI 冒烟 |
| 并发/幂等 | 签到、领任务、打卡、点评、喂食、评价点赞、动态点赞、收藏、关注、评论、分组（12 并发） | 并发测试 |

### 1.2 不纳入范围（诚实边界）

- 真实 LLM 厂商调用（无 API Key；用「未配置→降级规则推荐」验证链路，`go-backend/test/e2e-gaps.mjs` 另用本地协议桩验证过 OpenAI/Anthropic 协议）。
- 安卓真机原生壳（Capacitor）：以 Playwright + 模拟原生桥验证，未在实机点按。
- 抠图模型出图质量（matting 服务仅做接口连通/返回 URL 验证）。
- 第三方高德地图瓦片可用性（离线回退图属预期降级）。
- 真实 FZU CAS 校方认证（demo 桩模式可完整走通协议）。

---

## 2. 测试分层与数量

```
        /\        UI 冒烟（Playwright）        10 条   ui-smoke.test.mjs
       /  \
      /----\      接口集成（正向 + 负向 + 并发） 125 + 37 + 46 + 12
     /      \
    /--------\    单元测试（Go 111 + Node 27 + 前端 63）
   /__________\
```

| 层 | 套件 | 文件 | 数量 | 运行方式 |
|--|--|--|--:|--|
| 单元 | Go 后端单元测试 | `go-backend/internal/**/**_test.go` | 111 | `go test -count=1 ./...`（或 `report.mjs` 自动跑） |
| 单元 | Node 回退版单元测试 | `backend/test/unit.test.js` | 27 | `cd backend && npm test` |
| 单元 | 前端纯工具单元测试 | `tests/frontend-unit/*.test.js` | 63 | `cd tests && npx vitest run` |
| API | 全量接口冒烟 | `tests/full-smoke.mjs` | 125 | `node full-smoke.mjs` |
| API | 业务闭环集成 | `tests/api-integration.test.mjs` | 37 | `node api-integration.test.mjs` |
| API | 异常路径与安全（负向 + 其余路由覆盖） | `tests/api-negative.test.mjs` | 46 | `node api-negative.test.mjs` |
| API | 并发 / 幂等 / 余额一致性 | `tests/concurrency.test.mjs` | 12 | `node concurrency.test.mjs` |
| UI | Playwright UI 冒烟（桌面+移动+平板） | `tests/ui-smoke.test.mjs` | 10 | `node ui-smoke.test.mjs` |
| UI | 端到端验收 + 三视口回归 | `tests/e2e-verify.test.mjs` | 11 | `node e2e-verify.test.mjs` |
| UI | 合并页/我的页定点回归 | `tests/verify-consolidation.mjs` | 20 | `node verify-consolidation.mjs` |
| 验收 | 十轮全量验收（静态/DB/权限/闭环/浏览器） | `tests/rounds-10-acceptance.test.mjs` | 107 | `node rounds-10-acceptance.test.mjs` |

> 一键全量：`cd code/tests && bash run-all.sh`（或 PowerShell `run-all.ps1`）；报告：`node report.mjs` → `report/report.html` / `report.json` / `SUMMARY.md`。

---

## 3. 用例表（新增自动化套件）

### 3.1 接口异常路径（`api-negative.test.mjs`，46 条）

| 编号 | 标题 | 前置 | 步骤 | 预期 | 优先级 | 层级 |
|--|--|--|--|--|--|--|
| AUTH-NEG-001 | 未登录访问受保护接口 | 无 token | GET/POST 15 个受保护接口 | 统一 401 / code 40101 / 无 data | P0 | API |
| AUTH-NEG-002 | 伪造/非法 JWT | 非法 token | 带 token 请求 /auth/me | 401 / 40101 | P0 | API |
| AUTH-NEG-003 | 验证码缺失/错误/重放 | 测试账号 | 登录不带验证码 / 错码 / 重放同 captchaId | 均 422 / 40001 | P0 | API |
| AUTH-NEG-004 | 密码错误 | 测试账号 | 错误密码 + 正确验证码 | 422 / 40001，无 token | P0 | API |
| AUTH-NEG-005 | 注册参数校验 | — | 短用户名 / 非法字符 / 短密码 / 重复用户名 | 422/422/422/409 | P0 | API |
| AUTH-NEG-006 | 验证码结构 | — | GET /auth/captcha | captchaId + SVG data URI + 4 位 debugCode | P1 | API |
| AUTHZ-001 | 普通用户访问管理接口 | 学生 token | 7 个 /admin 接口 | 403 / 40301 | P0 | API |
| AUTHZ-002 | 越权删改他人动态 | 两账号 + 动态 | 他人 DELETE/PUT 动态 | 403 / 40301，原内容不变 | P0 | API |
| AUTHZ-003 | 越权删他人评价 | 两账号 + 评价 | 他人 DELETE 评价 → 本人 DELETE | 他人 404 / 本人 200 | P0 | API |
| AUTHZ-004 | 关注/取关自己 | 登录 | POST/DELETE /users/:self/follow | 422 / 40001 | P1 | API |
| AUTHZ-005 | 游客可读不可写 | 无 token | GET feed → POST posts | 200 / 401 | P1 | API |
| CONTENT-NEG-001 | 不存在资源 404 | — | 10 个详情/统计接口用 99999999 | 404 / 40401 | P0 | API |
| CONTENT-NEG-002 | 非法 id 格式 | — | 7 个接口用 `abc` | 422 / 40001 | P1 | API |
| CONTENT-NEG-003 | 未知路由/方法 | — | GET 未知 / DELETE /health | 404 / 40401 JSON | P1 | API |
| CONTENT-NEG-004 | 分页极端值收敛 | — | page=abc/size=-5、page=99999、size=99999 | 200，list ≤ 50 | P1 | API |
| CONTENT-NEG-005 | 非法枚举参数 | — | sort/subjectType/compare/type/rankings/search | 422 或空数组，不 500 | P1 | API |
| CONTENT-NEG-006 | 筛选一致性 | — | 不存在品类/非法 type | 空集 / 200 | P2 | API |
| REVIEW-NEG-001 | 点评参数校验 | 学生 token | 缺 subjectType / 非法类型 / 对象不存在 / 维度缺失 / 越界 0 与 6 / 小数 / 不适用维度 | 422×6 + 404 | P0 | API |
| REVIEW-NEG-002 | 重复点评 | 已点评 | 同对象再点评 | 409 / 40402 | P0 | API |
| REVIEW-NEG-003 | 敏感词机审分流 | 学生 token | 含 1 级词「难吃」→ 查详情；含 2 级词「垃圾窗口」→ admin 驳回 | 1 级打码直发(status 0)；2 级 status 1 转人工 | P0 | API |
| REVIEW-NEG-004 | 点赞 toggle 语义 | 两账号 + 评价 | OTHER 赞 → 再赞；不存在评价赞 | liked true/count 1 → false/0；404 | P1 | API |
| REVIEW-NEG-005 | 投票值域与状态 | 学生 token | value=5 → value=1 → vote-status → 复位 | 422 → value 1 回显 → 0 | P2 | API |
| SOCIAL-NEG-001 | 动态内容校验 | 学生 token | 空 / 1001 字 / 1000 字 | 422 / 422 / 200 | P1 | API |
| SOCIAL-NEG-002 | 评论校验 | 动态 | 空 / 301 字 / 父不存在 / 正常评论 / 他人删 | 422×2 / 404 / 200+count 1 / 403 或 404 | P1 | API |
| USER-NEG-001 | 收藏校验 | 学生 token | subjectType 9 / listType 9 / listType 2 无 groupId / DELETE targetType 9 | 422×4 | P1 | API |
| USER-NEG-002 | 收藏分组校验 | 学生 token | 空名 / 33 字 / 正常建 / 他人改名 | 422×2 / 200 / 403 或 404 | P2 | API |
| USER-NEG-003 | 打卡校验 | 学生 token | 缺对象 / 点位不存在 / visibility 9 | 422 / 404 / 422 | P1 | API |
| USER-NEG-004 | 草稿校验 | 学生 token | 缺 draftType / 不存在 GET/PUT | 422 / 404×2 | P2 | API |
| USER-NEG-005 | 手账归属 | 两账号 + 手账 | 他人 GET/PUT/DELETE | 404×3 | P1 | API |
| USER-NEG-006 | 任务/宠物校验 | 学生 token | 任务不存在 / 未完成领取 / 空名 / 17 字名 / 不存在装扮 / 缺 dress_id | 404 / 422×5 | P1 | API |
| USER-NEG-007 | AI 校验 | 学生 token | 空问题 / 缺 baseUrl / 缺 apiKey / 不存在模型 PUT/DELETE | 422×3 + 404×2 | P1 | API |
| USER-NEG-008 | AI 降级推荐 | 无密钥 | 问「10 元以内麻辣烫」 | degraded=true，answer/recs 非空，无明文密钥 | P1 | API |
| USER-NEG-009 | 举报/点位提交校验 | 学生 token | 缺理由 / submitType 9 / 补菜品缺档口 | 422×3 | P2 | API |
| ADMIN-NEG-001 | 管理端参数校验 | 管理员 | 空敏感词 / 不存在提交驳回 / 非法状态 / 处置缺理由 | 422/404/422/422 | P1 | API |
| ADMIN-NEG-002 | 敏感词闭环 | 管理员 | 新增 → 关键词查列表可见 → 删除 → 再查不可见 | 200 ×4 | P1 | API |
| SEC-001 | SQL 注入无效 | — | search/品类/排序 注入载荷 | 200 且不命中/不 500，服务仍健康 | P0 | API |
| SEC-002 | XSS 纯文本存储 | 学生 token | 发布 `<script>` 内容 → 读回 | 原样存储 | P1 | API |
| SEC-003 | 上传校验 | 学生 token | 假图片 / 5MB+ / 空请求 | 422 / 413 / 422 | P1 | API |
| SEC-004 | 敏感信息不泄露 | 学生 token | 错误响应无堆栈/SQL；/auth/me 无密码字段；模型列表密钥掩码 | 通过 | P0 | API |
| CLEAN-001 | 清理测试账号 | — | cleanup_fixtures | 清理 ≥2 账号 | P1 | API |
| FZU-NEG-001 | CAS 演示桩模式 | — | GET /auth/fzu/cas/mode；GET /auth/fzu/cas/login | mode=demo + 初始口令提示；cas/login 422/40001 | P1 | API |
| FZU-NEG-002 | SSO 演示桩校验 | — | POST /auth/fzu/sso：带 ticket / 学号非 9 位 / 口令错误 | 422/40001 ×3 | P1 | API |
| FZU-NEG-003 | 绑定/解绑/改口令 | 未绑定账号 | bind 错口令 → PUT /me/fzu/password → DELETE /auth/fzu/bind | 422 / 422 / 200 幂等（fzu_verified=false） | P1 | API |
| MGR-NEG-001 | 档口负责人权限 | 普通用户/管理员/游客 | GET summary、POST posts（非负责人）；管理员；未登录 | 403/40301 ×3（管理员非负责人同样 403）；401 | P1 | API |
| ADMIN-NEG-003 | 管理端写操作校验 | 管理员 | 档口/菜品/用户状态非法、用户不存在、处置管理员、举报不存在/action 非法、平台模型不存在、重置口令过短 | 422×5 / 404×2 / 403 | P1 | API |
| ADMIN-NEG-004 | 管理端闭环（自建数据） | 管理员 + 两测试账号 | 禁言→写操作 40302→恢复；用户内容；举报处置；push/run；stickers/sync | 40302 拦截；恢复后可写；结构完整；幂等 | P1 | API |

### 3.2 并发 / 幂等（`concurrency.test.mjs`，12 条，并发度 12）

| 编号 | 标题 | 预期 | 优先级 |
|--|--|--|--|
| CONC-001 | 并发签到 12 次 | 恰好 1 成功、11×409、0×5xx；user_signin 1 行；道具 1 个；金币 = 单次奖励 | P0 |
| CONC-002 | 并发领取同一每日任务 12 次 | 恰好 1 成功；金币只加一次；task_claim 1 行；金币流水 1 行 | P0 |
| CONC-003 | 并发同地点打卡 12 次 | 恰好 1 成功、11×409；check_in 1 行 | P0 |
| CONC-004 | 并发同菜品点评 12 次 | 恰好 1 条落库、其余 409；review 1 行 | P0 |
| CONC-005 | 并发喂食 12 次（资源有限） | 0×5xx；成功数 = 可用资源数（道具+金币/10）；余额不为负；feed_record = 成功数 | P0 |
| CONC-006 | 并发点赞同评价 12 次 | 0×5xx；12 次 toggle 均 200；like_count = review_like 真实行数；奇偶性正确 | P0 |
| CONC-007 | 并发点赞同动态 12 次 | 0×409/5xx；post.like_count = post_like 真实行数 | P0 |
| CONC-008 | 并发收藏同对象 12 次 | 0×5xx；favorite 唯一 1 行；状态 favored | P1 |
| CONC-009 | 并发关注同一用户 12 次 | 0×5xx；follow_relation 唯一 1 行；follow-status true | P1 |
| CONC-010 | 并发评论同动态 12 次 | 0×5xx；12 条落库；comment_count = 真实行数 | P1 |
| CONC-011 | 并发建收藏分组 12 次 | 全部成功；favorite_group 12 行 | P2 |
| CLEAN-001 | 清理测试账号 | 清理 ≥1 账号 | P1 |

### 3.3 UI 冒烟（`ui-smoke.test.mjs`，10 条）

| 编号 | 标题 | 视口 | 预期 | 优先级 |
|--|--|--|--|--|
| UI-001 | 首页渲染 | 1280×800 | 顶栏 + 4 场景格（校内食堂/学生街/永嘉天地/校外周边）+ 菜品卡 ≥6；无 JS 异常；截图 | P0 |
| UI-002 | 真实 UI 登录 | 1280×800 | 拦截 captcha 取 debugCode → 填表提交 → 跳转首页，localStorage 写入 fk_token/fk_user | P0 |
| UI-003 | 搜索弹窗 | 1280×800 | 顶栏 .search-box → .sd-input 输入「闽菜」回车 → /search 结果网格有菜品卡 | P0 |
| UI-004 | 地图筛选 | 1280×800 | /map → /search，气泡 ≥10；点「食堂」后收敛且选中态正确；截图 | P0 |
| UI-005 | 点位详情 | 1280×800 | h1 非空、写评价按钮存在、地图回链 → /search?focus=；截图 | P0 |
| UI-006 | 社区 | 1280×800 | 热门/最新/关注 3 tab；动态卡 ≥1；切「热门」选中态 | P1 |
| UI-007 | 登录态主流程 | 1280×800 | /me 两行工具+4 固定项+分页圆点；/pet 舞台图；/ai 提问出现非「思考中」回答（降级推荐） | P0 |
| UI-008 | 管理后台 | 1280×800 | admin 进入 /admin/dashboard 6 个 KPI；普通用户被守卫踢出 /admin | P0 |
| UI-009 | 移动端 390×844 | 390×844 | /、/circle、/pet、/me、/search 无横向溢出；搜索页顶栏隐藏、胶囊搜索可见 | P0 |
| UI-010 | 平板 768×1024 | 768×1024 | /、/map、/search?category=闽菜 无横向溢出 | P1 |

### 3.4 单元测试（新增部分）

| 文件 | 包/模块 | 覆盖点 | 数量 |
|--|--|--|--:|
| `go-backend/internal/pkg/response/response_test.go` | response | OK 信封/无尾随换行/data 恒存在；10 个错误工厂 HTTP+业务码+文案；Conflict data 透传；1062→409；未知错误→500 且不泄露内部信息 | 7 |
| `go-backend/internal/pkg/dfa/dfa_test.go` | dfa | 空文本/空词库/1 级打码/最长匹配/大小写不敏感/多命中/未命中不改/重建替换/空词跳过 | 9 |
| `go-backend/internal/pkg/imagehash/imagehash_test.go` | imagehash | Sniff jpeg/png/webp/gif/text/过短/空；DHash 确定性；不同图距离>0；非法字节报错；Hamming 位计数 | 5 |
| `go-backend/internal/pkg/secretbox/secretbox_test.go` | secretbox | 加解密往返（含长密钥/中文/空明文）；随机 IV；篡改任一字节解密为空；非法密文；换主密钥解不开；encKey 回落 jwtSecret | 7 |
| `go-backend/internal/model/pagination_test.go` | model | PageQuery 缺省/负数/上限；Offset；PageResult | 3 |
| `go-backend/internal/config/config_test.go` | config | 默认值（Port/Debug false/JWT/MySQL/AI/FZU）；业务常量（限流/上限/成长目标/头衔）；env 覆盖；非法 PORT 回落；DEBUG 仅字面 true | 5 |
| `go-backend/internal/handler/helpers_test.go` | handler | Health 信封；pageInt；parseNumberValue；isInteger；truthy；stringValue/stringList；truncateRune；strOrEmpty/numValue；toInt64；statusOf | 10 |
| `go-backend/internal/service/pure_funcs_test.go` | service | ParseConditions（价格区间/上限/下限/便宜默认/忌口/外卖/品类/截断）；ruleAnswer；maskKey；normalizeProtocol；typeText；candidatePayload；levelOf；moodOf；rewardOf；jsonNumber；containsStr/trimList；clamp/clampDefault；safeDate；safeLayout（清洗/上限 60）；normalizeDimensionConfig；normalizeGroupInput；normalizePresetInput；presetBound；boolish；hotScore；parseTime；imageURL；refID/toNum；refsOf；mediaOf；NormalizeTopics；parseJSONObject；as* 助手；merge/filterTruthy/placeholders/int64Args/splitArrStrings；todayStr/prevDay；parseArr；oneOfInts/isInt；toNumber；asPositiveInt；str/strconvFormat；splitCSV/sliceN；parseIntArray；isDuplicateKey | 57 |
| `tests/frontend-unit/format.test.js` | utils/format.js | 常量映射；fmt_score；score_color；cover_url/img_url/avatar_url；pwd_strength；time_ago | 17 |
| `tests/frontend-unit/filter-groups.test.js` | utils/filter-groups.js | 常量；normalize_presets；default_keyword_groups；build_filter_groups（默认顺序/类型分组/关键词/区间/评分档位/排序/后台布局/兜底） | 15 |
| `tests/frontend-unit/pet-face.test.js` | utils/pet-face.js、pet-dress-unlock.js | 饱腹度衰减分段；表情状态机（白天/夜间/投喂中）；标签；图片路径；装扮解锁表 38 件；apply_unlock_rules | 16 |
| `tests/frontend-unit/storage-asset-cache.test.js` | utils/storage.js、asset-base.js、page-cache.js | localStorage JSON 读写与容错；资源根 URL；页面缓存版本与滚动记忆/内部滚动快照 | 15 |

> 既有 Go 单测 `service_test.go` 8 条（pushWeekKey / parseScopes / normalizeTags / present / DecodeJSONRows / pushScheduleTick / 重试 / recommendedBit）计入 Go 111 条。

---

## 4. 缺陷清单（本次测试暴露并修复）

见 [`report/bugs-found.md`](report/bugs-found.md) 与 `report/bugs-found.json`（供 report.mjs 渲染）。摘要：

| # | 缺陷 | 位置 | 修复 | 回归用例 |
|--|--|--|--|--|
| 1 | 已拥有装扮再次切换报 409（`user_dress.dress_id` 为 VARCHAR 却扫描进 `int64`） | `go-backend/internal/service/pet.go` `WearDress` | 改扫 `string` | rounds-10 R5-10；`concurrency` 相关 |
| 2 | 并发喂食出现 50001（事务内 `INSERT IGNORE INTO pet` 共享锁升级排他锁死锁） | `go-backend/internal/service/pet.go` `Feed` | 事务外先懒创建宠物行 | `CONC-005` |
| 3 | 并发领取任务金币超发（多个请求同时通过非事务预检，重复写 `coin_transaction`） | `go-backend/internal/service/task.go` `ClaimTask` | 事务内先 `SELECT ... FOR UPDATE` 锁用户行，已领取直接 409 | `CONC-002` |
| 4 | 并发点赞评价出现 50001（`review_like` 先 INSERT IGNORE 再 DELETE/UPDATE 计数竞态） | `go-backend/internal/service/review.go` `ToggleLike` | 事务 + `review FOR UPDATE`，`like_count` 以 `review_like` 真实计数回写 | `CONC-006` |
| 5 | 并发点赞动态出现 409/计数失真（先查后插无锁） | `go-backend/internal/service/post.go` `ToggleLike` | 事务 + `post FOR UPDATE`，`like_count` 以 `post_like` 真实计数回写 | `CONC-007` |
| 6 | rounds-10 验收脚本断言过期（表数 37→88、map-view 已并入 search-view、道具由签到发放、`location.origin`→`site_origin()`、首页榜单改版） | `code/tests/rounds-10-acceptance.test.mjs` | 按当前实现口径迁移断言（保住能力、更新 DOM/符号）；`run_seed_in_backend` 改走 `dafu-seed` 镜像 | `rounds-10` 107/107 |

---

## 5. 验收（DoD 对照，见 `report/SUMMARY.md`）

- [x] `tests/` 目录 + `README.md`（怎么装、怎么跑、前置条件）
- [x] `tests/test-plan.md`（范围 + 用例表）
- [x] 单元测试 ≥ 20 条，全部可运行（Go 111 / Node 27 / vitest 63）
- [x] 接口测试覆盖核心接口：正常（full-smoke 125 + api-integration 37）+ 参数非法 + 未登录 + 不存在/边界（api-negative 46）；**202/202 条路由全部被 run-all 脚本引用覆盖**
- [x] 并发/性能用例：12 并发 12 条，断言业务规则（恰好一次 / 计数一致 / 余额不为负）
- [x] Playwright UI 冒烟 10 条，桌面 + 移动 390 + 平板 768，失败截图 + trace
- [x] 测试报告落盘：`report/report.html`、`report/report.json`、`report/SUMMARY.md`、`report/logs/*.log`、`report/screenshots/*.png`
- [x] CI：`.github/workflows/tests.yml`（push / PR 自动跑单元层 + 前端 verify:ui + Go verify；服务层在 CI 以 compose 启动后跑）
- [x] 测试可重复：自建随机后缀账号 + 退出清理；不依赖生产库；限流计数测试前清理
- [x] `tests/report/bugs-found.md` 列出发现的缺陷与修复
- [x] 未改业务逻辑之外的代码：仅修复测试暴露的 5 个真实缺陷（见上表），其余为测试与文档
