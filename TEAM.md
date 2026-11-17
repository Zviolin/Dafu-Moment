# 大福食刻 DAFU MOMENT · 团队成员与分工

> 团队：**知食份子** ｜ 项目：**大福食刻 DAFU MOMENT**（福州大学校园就餐点评平台）
> 更新：2026-12-16
> 用途：记录当前团队的基础信息（姓名 / GitHub / 邮箱）与分工边界，供本地 git 署名、代码归属与协作对接使用。

## 一、成员总表

| 角色 | 姓名 | 缩写 | GitHub | 邮箱（QQ） | 负责模块 |
| --- | --- | --- | --- | --- | --- |
| 队长 | 张伟林 | zwl | `Zviolin` | 164321595@qq.com | 后端 + 部署 |
| 队员 | 方韵希 | fyx | `ccccci888` | 2898795253@qq.com | 管理后台 |
| 队员 | 林彩华 | lch | `lchleee` | 2393834188@qq.com | 数据收集 |
| 队员 | 王一帆 | wyf | `wangyifan855` | 3431049716@qq.com | 首页、社区等布局设计 + 最终前端汇总 |
| 队员 | 林青妍 | lqy | `Forest-salt` | 2606086308@qq.com | 宠物 + AI 组合等功能前端对接（转盘、饭 BTI 等） |

> GitHub 账号均已在仓库协作者（Collaborator）列表中。
> 队长张伟林（`Zviolin`）= 仓库所有者，对应 README 中的 `Zviolin/Dafu-Moment`。

## 二、分工说明

### 队长 · 张伟林 —— 后端 + 部署

- **后端**：默认 Go 后端 `code/go-backend`（202 条路由，`handler → service → store` 分层）与 Node 回退版 `code/backend`（契约对照）
- **数据库**：表结构与增量迁移（`code/backend/sql/init.sql`、`code/backend/sql/migration/`、`code/deploy/sql/migrations/`）
- **部署**：Docker Compose 编排、离线镜像打包（`code/deploy/build-and-pack.ps1`）、服务器部署 / 升级 / 迁移脚本（`load-and-up.sh`、`upgrade.sh`、`migrate.sh`）
- **安卓壳**：Capacitor 原生工程（`code/frontend/android/`）、APK 打包与签名（`code/docs/Capacitor打包APK说明.md`）
- **收口**：集成联调、测试验收、交付包维护

### 方韵希（fyx）—— 管理后台

- 管理后台页面 `code/frontend/src/views/admin/`：`dashboard-view`（数据看板）、`moderation-view`（内容治理：审核 / 举报 / 用户 / 词库）、`content-view`（内容维护）、`ai-providers-view`（AI 供应商管理）、`fzu-accounts-view`（统一身份账号）、`admin-layout`
- 管理端请求封装 `code/frontend/src/api/admin.js` 与后端管理员接口联调（审核、举报、用户治理、敏感词、点位提交审核、评分维度等）
- 后台是独立宽幅布局，不在 `/admin` 内重复挂前台顶栏 / tabbar

### 林彩华（lch）—— 数据收集

- 点位（canteen）/ 档口（station）/ 菜品（dish）等基础数据的收集、清洗与整理
- 数据落地：`code/data/`（`data/db3/sql/`、`data/db3/collection/places.json`、`qishan.geojson` 等）与种子数据 SQL
- 字段质量核对：坐标、人均价、评分、招牌菜、营业时间、封面对象键等
- 数据变更同步文档（`开发文档/04-数据库设计.md`）与迁移脚本

### 王一帆（wyf）—— 首页、社区等布局设计 + 最终前端汇总

- 首页 `home-view.vue`、社区 `circle-view.vue` / `post-detail-view.vue` / `post-publish-view.vue` 等页面的布局设计与实现
- 前端整体布局与视觉规范收口（`styles/global.css` token、`npm run verify:ui` 0 违规）
- **最终前端汇总**：页面整合、跨页联调、构建与 UI 审计、对接各页面负责人

### 林青妍（lqy）—— 宠物 + AI 组合等功能前端对接

- 宠物系统：`pet-view.vue`（福宝小屋 / 照顾卡）、`pet-community-view.vue`（福宝广场 / 宠物档案）
- AI 助手：`ai-view.vue`（福宝对话、侧边栏、模型设置、与宠物形象绑定，`utils/pet-face.js`）
- 玩法页面：转盘 `wheel-view.vue`、饭 BTI `mbti-view.vue` 等的前端对接与联调
- 对应接口对接：`api/index.js` 中 pet / ai / wheel / mbti 等域

## 三、模块 ↔ 代码位置速查

| 负责人 | 模块 | 主要代码位置 |
| --- | --- | --- |
| 张伟林 | Go 后端 | `code/go-backend/`（`internal/app/app.go`、`handler/`、`service/`、`store/`） |
| 张伟林 | Node 回退版 | `code/backend/src/` |
| 张伟林 | 部署 / 离线包 | `code/deploy/`、`code/docker-compose.yml` |
| 张伟林 | 安卓壳 | `code/frontend/android/`、`code/app/` |
| 方韵希 | 管理后台 | `code/frontend/src/views/admin/`、`code/frontend/src/api/admin.js` |
| 林彩华 | 数据 | `code/data/`、`code/backend/sql/`、`code/deploy/sql/` |
| 王一帆 | 首页 / 社区 | `code/frontend/src/views/home-view.vue`、`circle-view.vue`、`post-*.vue`、`components/`、`styles/global.css` |
| 林青妍 | 宠物 / AI / 玩法 | `code/frontend/src/views/pet-*.vue`、`ai-view.vue`、`wheel-view.vue`、`mbti-view.vue`、`utils/pet-face.js` |

## 四、本地 git 配置（提交署名）

仓库已初始化本地 git：`origin` 指向 <https://github.com/Zviolin/Dafu-Moment.git>，`main` 分支以上游 `main` 为基线并叠加当前交付快照。

**一键配置（推荐，Windows PowerShell，在仓库根目录执行）**：

```powershell
powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member zwl   # 张伟林
powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member fyx   # 方韵希
powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member lch   # 林彩华
powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member wyf   # 王一帆
powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member lqy   # 林青妍
```

脚本只改本仓库 `.git/config`（`--local`），写入 `user.name` / `user.email`，并启用 `.githooks/pre-commit` 守卫与 `core.autocrlf false`。

**等价的手动命令**（`--local` 只作用于本仓库，不影响全局配置）：

```bash
# 张伟林（队长，zwl）
git config --local user.name "张伟林"
git config --local user.email "164321595@qq.com"

# 方韵希 fyx
git config --local user.name "方韵希"
git config --local user.email "2898795253@qq.com"

# 林彩华 lch
git config --local user.name "林彩华"
git config --local user.email "2393834188@qq.com"

# 王一帆 wyf
git config --local user.name "王一帆"
git config --local user.email "3431049716@qq.com"

# 林青妍 lqy
git config --local user.name "林青妍"
git config --local user.email "2606086308@qq.com"

# 协作默认值（五人相同）
git config --local core.autocrlf false
git config --local core.quotepath false
git config --local pull.rebase false
git config --local push.default current
git config --local core.hooksPath .githooks

# 核对
git config --local --list | grep -E 'user\.|core\.|pull\.|push\.'
```

- **GitHub 推送**：四名队员已是仓库 Collaborator，推送前把本机 SSH 公钥加到各自 GitHub 账号（Settings → SSH and GPG keys），或改用 HTTPS + Personal Access Token；**token / 密码不要写进仓库或脚本**。
- **署名口径**：本仓库默认用姓名；如课程要求「学号 + 姓名」（旧约定），在 `user.name` 前加学号即可（如 `102400102方韵希`）。`.mailmap` 已把历史提交里的多种署名归一为规范姓名/邮箱。
- **QQ 邮箱**：GitHub 提交邮箱与 QQ 邮箱一致即可在 GitHub 上关联到对应账号（需在 GitHub 账号中验证该邮箱，或开启「Keep my email addresses private」后用 noreply 地址）。

## 五、Git 仓库结构与成员分工

### 5.1 仓库内已配置的文件

| 文件 | 作用 |
| --- | --- |
| `.gitignore` | 忽略 `node_modules/`、`dist/`、`build/`、`.gradle/`、`backups/`、`deploy/images/`、`*.apk`、`*.tar`、`.env*`（保留 `.env.example`）、`*.keystore`、`keystore.properties`、`local.properties`、`.omc/`、`.claude/`、`tmp-*` 等 |
| `.gitattributes` | 行尾统一：源码 `eol=lf`、`*.sh` 强制 LF、`*.bat/*.ps1` 保持 CRLF、图片/压缩包按二进制处理 |
| `.mailmap` | 把历史提交中的多套署名（`Zviolin`、`Forest-salt`、`cici`、`wangyifan855`、`102400xxx姓名` 等）归一为规范姓名与邮箱 |
| `.github/CODEOWNERS` | 路径 → 负责人映射（见 5.2）；PR 修改对应路径时自动请求负责人评审 |
| `.githooks/pre-commit` | 提交前拦截 `.env`、keystore、apk/tar、超大文件（>30MB），并提醒未配置成员邮箱 |
| `.githooks/branch-naming.txt` | 分支命名与 PR 流程约定 |
| `tools/git-setup.ps1` | 成员一键配置脚本（`-Member zwl/fyx/lch/wyf/lqy`） |

### 5.2 分工 → 分支 → 代码归属（CODEOWNERS）

| 成员 | 缩写 | GitHub | 个人分支 | 负责路径（CODEOWNERS） |
| --- | --- | --- | --- | --- |
| 张伟林（队长） | zwl | `@Zviolin` | `feat/zwl-backend`、`feat/zwl-tests`、`feat/zwl-deploy` | `code/go-backend/`、`code/backend/`、`code/deploy/`、`code/docker-compose*.yml`、`code/frontend/android/`、`code/app/`、`code/matting/`、`code/tests/`；其余未列路径的默认负责人 |
| 方韵希 | fyx | `@ccccci888` | `feat/fyx-admin` | `code/frontend/src/views/admin/`、`code/frontend/src/api/admin.js` |
| 林彩华 | lch | `@lchleee` | `feat/lch-data` | `code/data/`、`code/backend/sql/`、`code/deploy/sql/` |
| 王一帆 | wyf | `@wangyifan855` | `feat/wyf-frontend` | `code/frontend/src/App.vue`、`styles/`、`components/`、`home-view.vue`、`search-view.vue`、`circle-view.vue`、`post-*.vue`、`list-view.vue`、`compare-view.vue` |
| 林青妍 | lqy | `@Forest-salt` | `feat/lqy-pet-ai` | `code/frontend/src/views/ai-view.vue`、`pet-view.vue`、`pet-community-view.vue`、`wheel-view.vue`、`mbti-view.vue`、`diet-plan-view.vue`、`diet-profile-view.vue`、`components/floating-ai-button.vue`、`utils/pet-*.js` |

### 5.3 分支与提交流程

```bash
# 1. 首次拉取/同步
git switch main && git pull

# 2. 切到自己的个人分支（本地已建好；新建功能分支用 feat/<缩写>-<主题>）
git switch feat/fyx-admin

# 3. 只改自己负责的模块，改完自测
cd code/frontend && npm run lint && npm run verify:ui

# 4. 只暂存自己改的文件并提交
git add code/frontend/src/views/admin/
git commit -m "feat(admin): 说明改了什么"

# 5. 推送并在 GitHub 开 PR，由队长或模块负责人评审后合入 main
git push -u origin feat/fyx-admin
```

- 各成员分支均从 `main` 基线切出，互不干扰；合并统一走 Pull Request，**不要直接向 `main` 强推**。
- 跨模块改动（例如改接口同时要改前端）先在群里对齐，PR 里 @ 对应负责人共同评审。
- 不提交 `.env`、keystore、apk、离线镜像；`pre-commit` 会拦截，不要用 `--no-verify` 绕过。

## 六、协作约定

- 代码规范、提交前检查、测试命令见根目录 `AGENTS.md` 与 `AI-START-HERE.md`；前端提交前跑 `npm run lint`、`npm run verify:ui`，后端改动跑 `code/go-backend/scripts/verify.sh`。
- 改接口同步 `开发文档/03-接口文档.md` + `code/go-backend/api/openapi.yaml`；改表同步 `开发文档/04-数据库设计.md` 与 migration。
- 安全底线：`.env*`、keystore、API Key、数据库密码不入库、不写进文档和聊天记录；生产 `DEBUG=false`。
