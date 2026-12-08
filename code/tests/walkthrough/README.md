# P0-4 全站走查脚本（Beta D1 骨架）

把「移动端全站走查修复」从主观翻页面变成**可重复执行的机器判据**：跑一遍就知道哪一页越界、哪一页按钮太小、哪一页被底栏压住，输出一份可直接贴进冲刺随笔的走查记录。

D1 交付的是**骨架**：判据、双视口、路由清单、报告格式、离线自证都已就位；D3—D6 每轮修复后重跑，把「失败数」写进当日走查记录即可。

## 一、七条判据

| 判据 | 名称 | 级别 | 判定口径 |
| -- | -- | -- | -- |
| R1 | 页面横向溢出 | error | 文档 `scrollWidth` 超出可视宽 ≥2px（出现左右可拖） |
| R2 | 元素越出视口 | error | 元素右边界超视口 / 左边界为负；已排除 fixed 弹层与横向滚动容器，只报根因元素 |
| R3 | 触控目标过小 | error | `a / button / [role=button] / label[for] / .tab / .icircle` 宽或高 < 32px（移动）、24px（桌面） |
| R4 | 底部 Tabbar 遮挡 | warn | 可点元素与固定底栏矩形重叠（不是「滚动到某处才遮挡」，是恒定重叠） |
| R5 | 文本被截断 | warn | 有直接文本、`overflow` 裁切、`scrollWidth` 溢出且没有 `title` 兜底 |
| R6 | 运行时错误 | error | `pageerror` 或 `console.error`（已过滤资源加载类噪声） |
| R7 | 页面疑似空白 | warn | `#app` 高度 < 200 且可见文本 < 20 字 |

级别约定：**error = 必须修**（P0-4 的修复清单来源），**warn = 记录后判断**（样式取舍类）。判据可数可勾选，符合「验收判据可数、可勾选」的规范要求。

## 二、怎么跑

前置：前端已起（默认 `http://localhost:8095`，即 docker compose 的 web 容器；`npm run dev` 的 5173 端口用 `--base` 覆盖）。

```bash
cd code/tests
npm install                                  # 首次：装 playwright-core

node walkthrough/p0-4-walkthrough.mjs                        # 全站 42 页 × 双视口
node walkthrough/p0-4-walkthrough.mjs --self-test            # 离线自证探测器（不用起站）
node walkthrough/p0-4-walkthrough.mjs --only=/search,/me     # 只走指定路由
node walkthrough/p0-4-walkthrough.mjs --viewport mobile      # 只走 390×844
node walkthrough/p0-4-walkthrough.mjs --token <jwt>          # 带登录态（推荐）
node walkthrough/p0-4-walkthrough.mjs --screens --out ./out  # 同时存截图 + 指定输出目录
```

> `--only` 用**等号**形式（`--only=/me`、`--only=me` 都可以）。注意 Git Bash / MSYS 会把 `/me` 改写成 `D:/.../PortableGit/me`——脚本按「尾部等于路由 path」匹配，改写后仍能对上；但空格分隔（`--only /me`）会让值变成独立参数，不能用。

浏览器不用自己配：脚本按「环境变量 `PW_CHROME` / `CHROME_PATH` → Chrome/Edge 常见安装路径 → playwright 自带内核」的顺序探测。团队里有人只装了 Edge 也能跑——这正是它替代既有 `stage-screenshots.mjs` 的原因（后者把 `C:\Users\Zviolin\...` 写死在文件里）。

## 三、参数

| 参数 | 默认 | 说明 |
| -- | -- | -- |
| `--base` | `http://localhost:8095` | 站点地址 |
| `--viewports` | `mobile=390x844,desktop=1280x900` | 可自定义，如 `mobile=390x844,mobile_s=360x740` |
| `--viewport` | — | 只跑单个视口名或尺寸，如 `--viewport=mobile` |
| `--only` | 全部 | 逗号分隔的 path 白名单 |
| `--routes` | `walkthrough/routes.p0-4.json` | 路由清单文件 |
| `--out` | `./walkthrough-out` | 报告与截图目录 |
| `--screens` | 关 | 存视口截图（`screens/<视口>__<路由>.png`） |
| `--token` | — | 登录态 JWT，写进 `localStorage.fk_token`，**绕过图形验证码** |
| `--user` | — | 登录用户 JSON，写进 `localStorage.fk_user`；管理台需 `role:1`，如 `--user='{"id":1,"nickname":"admin","role":1}'` |
| `--timeout` | 30000 | 单页超时（ms） |
| `--headed` | 关 | 显示浏览器窗口，便于现场演示 |

登录与权限：登录页有图形验证码，脚本自动填表会卡在验证码。取 token 的办法——在浏览器登录后，控制台执行 `localStorage.getItem('fk_token')`，把值传给 `--token`；同一个对象里的 `fk_user` 就是 `--user` 的值。
路由守卫有两道：`meta.auth` 只看 token，`meta.admin` 还要 `fk_user.role === 1`。所以**只给 `--token` 时管理台 4 页会被踢回首页**，脚本会记为 `skipped` 并注明「落到 / 而非 /admin/xxx」，不会拿首页的 HTML 冒充满意页——想要 42 页全绿，`--token` 和 `--user` 都得给。

## 四、输出

```
walkthrough-out/
├── walkthrough-report.md      # 人看的：总览 / 判据命中 / 逐页明细 / 问题清单
├── walkthrough-report.json    # 机器读的：CI 或后续比对基线用
└── screens/                   # --screens 时才有
```

`walkthrough-report.md` 的「三、逐页明细」一张表就是走查记录：页面 / 路由 / 视口 / 结果 / 首条问题，截图贴在后面即可作为 P0-4 的证据。退出码：有 error 页面 → 1，全通过 → 0，异常 → 2（方便 CI 与「双签」时判断）。

## 五、self-test 为什么必须有

没有它，脚本只是「看起来能跑」，无法向验收岗证明判据真的在判。`--self-test` 用 4 张内置页面验证探测器：

| 用例 | 期望 |
| -- | -- |
| clean | 零命中（正常页不许误报） |
| overflow | 命中 R1 + R2 |
| smalltap | 命中 R3 |
| blocked | 命中 R4 |

四个用例全部通过才说明探测逻辑可用。改判据后先跑 self-test 再跑全站——D1 定稿前实测抓出过两个真问题（`html` 默认滚动被误判成横滑容器导致 R2 全漏；移动仿真下 `innerWidth` 被放大导致越界元素贴边合法），都已修在代码里。

## 六、边界（写清楚，免得被当成万能）

- 只判**布局与交互可达性**，不判视觉审美、不判接口数据正确性（那是 H 岗证据包与 AC 终判的事）。
- R5 有噪声：设计上就用 `ellipsis` 截断的文案会命中，看 `title` 有没有兜底人工判。
- 未登录时 `auth` 页面会跳 `/login`，脚本记 `skipped` 而不是失败；管理台还会二次校验 `fk_user.role`，只给 `--token` 会被踢回首页（同样记 `skipped` 并写明原因）。路径与目标不一致一律不进判据，避免用错页面产出假通过。
- 页面依赖后端数据：后端没起或种子数据缺失时，空态页的判据结果参考价值有限——走查前先 `docker compose ps` 确认六容器健康。
- 骨架里**没有**做视觉回归（像素比对），D6 需要基线再说；`stage-screenshots.mjs` 的基线图可另存一份复用。

## 七、路由清单维护

`routes.p0-4.json` 按 `frontend/src/router/index.js` 维护，字段：

```json
{ "name": "通知中心", "path": "/notifications", "auth": true, "notes": "P1-4 落点" }
```

新增页面必须同步本文件，否则新页永远不进走查——这是这套骨架唯一需要人守的纪律。`desktop_only: true` 的页面（管理台）在移动端自动跳过。
