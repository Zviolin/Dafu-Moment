# tests · 自动化测试体系

> 大福食刻 DAFU MOMENT · 测试规范见 [`test-plan.md`](test-plan.md)（被测对象梳理 / 测试范围 / 用例表 / DoD）。
> 报告产物：`report/report.html`（自包含）、`report/report.json`、`report/SUMMARY.md`、`report/logs/*.log`、`report/screenshots/*.png`。

---

## 1. 前置条件

| 项 | 要求 |
|--|--|
| 服务 | `cd code && docker compose up -d`，六容器 healthy（`http://localhost:8095/api/health` 返回 `status:up`） |
| 后端调试位 | `dafu-backend` 容器 `DEBUG=true`（验证码接口回显 `debugCode`，测试才能自动登录；**生产绝不开启**） |
| Node | 20+（本机 26 亦可） |
| 测试依赖 | `cd code/tests && npm ci`（`playwright-core` + `vitest`） |
| 浏览器 | `npx playwright install chromium`（或使用系统 Chrome/Edge，`_playwright-exe.mjs` 自动探测） |
| 单元层 | Go 1.22+（`go test`）；Node 20+；无需服务 |
| 全新安装验证（rounds-10） | 本机有 `dafu-seed:v1.0-alpha` 镜像（Go 后端镜像不含 Node 种子脚本） |

检查 `DEBUG`：

```bash
docker inspect dafu-backend --format '{{range .Config.Env}}{{println .}}{{end}}' | grep DEBUG
```

## 2. 怎么跑

### 一键全量（推荐）

```bash
cd code/tests
bash run-all.sh              # 全量：接口 4 套 + 回归 2 套 + UI 2 套 + 单元层 → 生成报告
bash run-all.sh --fast       # 跳过 e2e-verify 与 rounds-10（约 3 分钟）
```

Windows PowerShell：

```powershell
cd code\tests
powershell -ExecutionPolicy Bypass -File .\run-all.ps1
powershell -ExecutionPolicy Bypass -File .\run-all.ps1 -Fast
```

### 分层单独跑

```bash
# 单元层（离线，不需要服务）
cd code/go-backend && go test -count=1 ./...          # Go 111 条
cd code/backend    && npm test                        # Node 回退版 27 条
cd code/tests      && npx vitest run                  # 前端纯工具 63 条

# 接口层（需服务 + DEBUG=true）
cd code/tests
node full-smoke.mjs                 # 全量接口冒烟 125（含临时账号清理自检）
node api-integration.test.mjs       # 业务闭环 37
node api-negative.test.mjs          # 异常路径与安全 + 其余路由覆盖 46
node concurrency.test.mjs           # 并发 / 幂等 12（12 并发）

# UI 层（需服务 + chromium）
node ui-smoke.test.mjs              # Playwright 冒烟 10（桌面 1280 / 移动 390 / 平板 768）
node e2e-verify.test.mjs            # 端到端验收 11 + 三视口
node verify-consolidation.mjs       # 合并页/我的页定点回归 20

# 验收层（~10 分钟；依赖 dafu-seed 镜像）
node rounds-10-acceptance.test.mjs  # 十轮全量验收 107

# 只汇总已有结果（不重跑单元）
node report.mjs --no-unit
```

> 各脚本都支持 `LB_BASE` 覆盖站点根（默认 `http://localhost:8095`）。
> 演示账号密码可用 `DAFU_ADMIN_PASSWORD` / `DAFU_STUDENT_PASSWORD` 覆盖（默认 `admin123` / `123456`）。

## 3. 目录

```
code/tests/
├── _test-kit.mjs               # 统一套件工具：case_it 登记 / 断言 / 结果落盘 / reset_rate_limit
├── _playwright-exe.mjs         # chromium 可执行文件探测
├── _fixture-cleanup.mjs        # 清理测试账号及其派生数据（含 follow_relation / user_signin / draft / ai_model 等）
├── api-negative.test.mjs       # 接口异常路径与安全 + 其余路由覆盖（46）
├── concurrency.test.mjs        # 并发 / 幂等 / 余额一致性（12）
├── ui-smoke.test.mjs           # Playwright UI 冒烟（10，失败截图 + trace）
├── full-smoke.mjs              # 全量接口冒烟（125）
├── api-integration.test.mjs    # 业务闭环集成（37）
├── e2e-verify.test.mjs         # 端到端验收 + 三视口（11）
├── verify-consolidation.mjs    # 定点回归（20）
├── rounds-10-acceptance.test.mjs # 十轮验收（107）
├── frontend-unit/              # 前端纯工具单元测试（vitest，4 文件 63 条）
│   ├── format.test.js
│   ├── filter-groups.test.js
│   ├── pet-face.test.js
│   └── storage-asset-cache.test.js
├── vitest.config.mjs
├── report.mjs                  # 统一报告生成器（跑单元层 + 汇总 → html/json/SUMMARY.md）
├── run-all.sh / run-all.ps1    # 一键全量
├── test-plan.md                # 测试计划（范围 / 用例表 / 缺陷清单 / DoD）
├── report/
│   ├── report.html             # 自包含 HTML 报告
│   ├── report.json             # 机器可读
│   ├── SUMMARY.md              # 一页纸总结
│   ├── bugs-found.md / .json   # 测试发现的缺陷与修复
│   ├── results/*.json          # 各新套件原始结果
│   ├── logs/*.log              # 各脚本完整输出
│   ├── screenshots/*.png       # Playwright 实拍截图（失败另存 ui-<编号>.png + trace.zip）
│   └── full-smoke-*.md / …     # 历史报告（只增不改）
├── archive/                    # 历史走查脚本（r39~r100，不再维护）
└── node_modules/               # 已安装：playwright-core + vitest
```

## 4. 报告

`node report.mjs` 会：

1. 执行单元层：`go test -count=1 -json ./...`、`node --test --test-reporter=tap test/`、`vitest run --reporter=json`；
2. 读取 `report/results/*.json`（api-negative / concurrency / ui-smoke）与 `report/logs/*.log`（full-smoke / api-integration / e2e-verify / rounds-10 / verify-consolidation）；
3. 生成 `report/report.html`（概览卡片 + 分层结果 + 失败清单 + 缺陷卡片 + 套件明细 + 截图墙）、`report/report.json`、`report/SUMMARY.md`。

> 单元层不重跑：`node report.mjs --no-unit`（复用 `report/results/unit-*.json`）。

## 5. 约定（新增用例请遵守）

- 用例编号：`<模块>-<类型>-<序号>`（如 `AUTH-NEG-001`、`CONC-005`、`UI-003`），断言体用 `_test-kit.mjs` 的 `case_it` 登记。
- 断言必须具体：状态码 + 业务码 + 关键字段/业务规则（禁止只断言 `status == 200`）。
- 自造数据：随机后缀账号 `it_<类型>_<时间戳>`，结束时 `cleanup_fixtures` 清理；不连生产库、不改种子数据。
- 限流：负向用例反复请求会触发固定窗口限流（register 5/时、review 10/时、login 10/10 分），用例前调用 `reset_rate_limit([...])`（只清 `rl:*` 键）。
- 新写测试放根目录或 `frontend-unit/`，不要放 `archive/`。
- `rounds-10` 需要后端 `DEBUG=true`；跑完生产环境记得改回 `false`。

## 6. 已知边界（诚实说明）

- AI 真实厂商调用无 Key：接口层验证「未配置→降级规则推荐」；协议级验证见 `code/go-backend/test/e2e-gaps.mjs`（本地桩）。
- 安卓真机原生壳未接入自动化（模拟原生桥验证）。
- 抠图服务仅验证接口连通与返回 URL，不评估出图质量。
- 单元层未启用 `-race`（本机 Windows 无 cgo/gcc；CI 的 ubuntu runner 可加 `go test -race`）。
