# 大福食刻 · 开发文档

> 福州大学校园就餐点评平台 ｜ 团队「知食份子」
> 本目录是**接手开发者的唯一入口**。原来的 7 份 PDF 已提炼为这里的 Markdown，代码变更时直接改这里。

## 从这里开始

| 文档 | 什么时候看 |
|--|--|
| **[../AI-START-HERE.md](../AI-START-HERE.md)** | **AI 接手第一站**：10 分钟速览、硬规则、当前状态快照、继续工作流程 |
| **[../AGENTS.md](../AGENTS.md)** | **全景手册**：代码地图、请求流、规范、启动/测试、交付清单 |
| [01-快速上手.md](01-快速上手.md) | **第一次接触项目**，5 分钟把服务跑起来 + 跑测试 |
| [02-架构总览.md](02-架构总览.md) | 想搞清整体分层、请求怎么走、为什么这样设计 |
| [03-接口文档.md](03-接口文档.md) | 202 个端点的业务清单（地图；机器可读口径以 `code/go-backend/api/openapi.yaml` 为准） |
| **[09-接口示例速查.md](09-接口示例速查.md)** | **真实请求/响应长什么样，照着抄就能调通（GPS）** |
| [04-数据库设计.md](04-数据库设计.md) | 88 张表里哪些在用、评分算法、改表流程 |
| [05-前端架构.md](05-前端架构.md) | 要加页面、改组件、调路由 |
| [06-后端开发规范.md](06-后端开发规范.md) | 写后端代码前必读，避免踩已有的坑 |
| [07-前端开发规范.md](07-前端开发规范.md) | 写前端代码前必读 |
| [08-常见坑与排查.md](08-常见坑与排查.md) | 遇到问题先查这里 |
| [10-全量功能测试报告.md](10-全量功能测试报告.md) | 全量 124 项接口 + 11 项浏览器 E2E 的结果与真 bug 修复记录 |
| [../code/tests/test-plan.md](../code/tests/test-plan.md) | **测试计划**：被测对象梳理、分层与用例表、缺陷清单、DoD；一键 `bash code/tests/run-all.sh`，报告 `code/tests/report/report.html` |
| [12-间距系统与视觉一致性.md](12-间距系统与视觉一致性.md) | **为什么元素对不齐**，8pt 阶梯 token + stylelint 强制 + 迁移指南 |
| [11-间距审计报告.md](11-间距审计报告.md) | 744 条违规间距的逐文件清单（改造工作底稿） |
| [13-UI规范落地记录.md](13-UI规范落地记录.md) | 2026-12-11 Ant 规范落地：token 补齐、等值替换、1126 处间距吸附、分层检查、截图验收 |
| [14-字号系统与统一记录.md](14-字号系统与统一记录.md) | Ant v6 推导的 12/14/16/20/24/30/38/46/56/68 十档、754 处统一与视觉验收 |
| [15-完整设计Token规则.md](15-完整设计Token规则.md) | 间距/字号/行高/圆角/控件高度/图标全量 token、Ant 源码来源、审计与验收 |

> **规范与变更记录分开**：`01–15` 是通用规范与项目级基线，日常开发以这些为准；
> `16–20` 是单次功能/页面/适配的落地记录，放在 [变更记录/](变更记录/)，不属于统一规范。

> **Go 后端重构**：默认 compose 的 `backend` 已切换为 Go 版（`code/go-backend`，监听 3000），原 Node 版代码与镜像完整保留，可用 `code/docker-compose.node.yml` 回退；前端无需改动即可对接。2026-12-11 前端单独完成 UI 规范等值 token 化与分层检查（功能、视觉不变），见 [13-UI规范落地记录.md](13-UI规范落地记录.md)。
> 路由与 `backend/src/routes/index.js` 逐条对齐（201 条），Go 版另新增 `GET /users/:id/follows`（任意用户关注/粉丝列表），共 202 条；进度、目录结构与验证结果见 `code/go-backend/README.md`；
> 工程规范参考 `规范参考/`。

## 三个自检入口

```bash
# 默认 Go 后端：格式 + 构建 + vet + 单测
cd code/go-backend
bash scripts/verify.sh

# 全量接口冒烟（需 compose 服务已启动；当前 124 项）
cd ../tests
node full-smoke.mjs
```

Node 回退版的离线自检命令仍可用：

```bash
cd code/backend
npm run preflight    # 环境能不能起来，逐项检查并告诉你修法
npm test             # 单元测试，离线跑，几秒出结果
npm run snapshot     # 打印实际行为值（敏感词打码、业务码、密钥加解密、常量）
```

**改动后端代码前先跑对应版本的校验；Go 版路由变更后还要重新生成 OpenAPI。**

## 一句话说清这个项目

学生查食堂/档口/菜品 → 看多维评分 → 写点评 → 收藏想吃。附带 AI 助手「福宝」（用平台自己的评价做知识库）、打卡手账、福宝宠物养成、社区动态、管理后台。**纯内容平台，不做外卖/下单/支付。**

## 技术栈速查

| 层 | 选型 |
|--|--|
| 前端 | Vue 3 + Element Plus + Pinia + Vue Router + Vite；自绘瓦片地图（`tile-map.vue`）；Capacitor 6 打安卓包 |
| 后端 | Go 1.23 + net/http（默认）；Node.js + Express（回退版，`docker-compose.node.yml`）；JWT 鉴权 |
| 存储 | MySQL 8（手写 SQL，无 ORM）+ Redis（限流）+ MinIO（图床） |
| 部署 | Docker Compose 六容器，对外 8095 |

## 目录速查

```
code/
├── go-backend/           # 默认后端（Go，202 条路由；见 code/go-backend/README.md）
│   ├── cmd/server/       # 入口
│   ├── internal/         # app / handler / service / middleware / store
│   └── api/openapi.yaml  # 202 条路由的 OpenAPI 3（脚本生成）
├── backend/src/          # Node 回退版（契约对照保留）
│   ├── index.js          # 启动入口：建表 → 种子 → 词库 → 定时任务 → 监听
│   ├── app.js            # Express 装配（中间件、/img 代理、错误处理）
│   ├── config.js         # 全部配置与数值常量（限流阈值、权重等都在这里）
│   ├── routes/index.js   # Node 回退版接口（Go 版 202 条见 internal/app/app.go）
│   ├── services/         # 39 个业务服务，路由只做参数转换，逻辑都在这里
│   ├── db/               # MySQL 池 / Redis / MinIO / 3.0 结构守卫
│   ├── middleware/       # 鉴权四档、限流、错误处理
│   └── utils/            # 业务码、DFA 敏感词、验证码、密钥加密、CAS
├── frontend/src/
│   ├── views/            # 38 个前台页面（另有 views/admin/ 5 个后台页面 + admin-layout 布局）
│   ├── components/       # 20 个自研组件
│   ├── api/              # 按域分组的请求函数
│   └── stores/           # Pinia：auth / coin / search
└── tests/                # 4 个主测试（api-integration / e2e-verify / full-smoke / rounds-10-acceptance）
    └── archive/          # 历史轮次的一次性走查脚本（walkthrough-rXX，留档不再跑）
```

> `tests/archive/` 里的 50 多个 `walkthrough-rXX` 是各轮迭代的一次性验收脚本，保留是为了留住验收痕迹。**新写测试别放这里**，放在 `tests/` 根目录。

## 版本基线

| 项 | 值 |
|--|--|
| 来源分支 | `feat/beta-d7-final` |
| HEAD | `acbb125` |
| 后端代码量 | 约 14,000 行 |
| 前端代码量 | 约 31,000 行 |
| 接口数 | 202（Go 默认后端，含 admin 子路由） |
| 旧链表数 | 35（库 `dafu`） |
| 3.0 链表数 | 78 表 / 545 列 / 106 外键（库 `dafu_shike`） |

## 修改文档的约定

- 改了接口 → 同步改 `03-接口文档.md`
- 改了表结构 → 同步改 `04-数据库设计.md`，并新增 `backend/sql/migration/0XX_xxx.sql` + 对应 rollback
- 新增了踩坑经验 → 追加到 `08-常见坑与排查.md`

文档跟代码走，不跟人走。做完一次改动顺手更新一行，比事后补一份 PDF 省事得多。
