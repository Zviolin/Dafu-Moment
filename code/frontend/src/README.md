# 前端源码分层说明（src）

> 本目录沿用《开发文档/05-前端架构.md》的既有分层，不搬目录、不做一次性 FSD 重构。
> 分层不是命名洁癖：它决定了「页面能依赖谁、工具函数绝不能反向依赖谁」，由
> `npm run audit:layers` 自动检查。

## 分层与依赖方向

```
main.js / App.vue / router    装配层（app）      可依赖所有层
        ↓
views/                        页面层             可依赖 components / stores / api / utils
        ↓
components/                   组件层             可依赖 stores / api / utils / 同层组件
        ↓
stores/                       共享状态           可依赖 api / utils
        ↓
api/                          请求层             可依赖 utils
        ↓
utils/                        纯工具             只依赖同层与第三方库
styles/global.css             全局样式与设计 token
```

规则：

1. **只允许向下依赖**：`utils` 不得 import `api/stores/components/views/router`；
   `api` 不得 import `stores/components/views/router`（`api/http.js` 只做 axios 封装）。
2. **页面之间不互相 import**：需要复用就抽成 `components/`，跳转走路由。
3. **业务请求统一走 `api/index.js`**：页面和组件不要直接 `axios.get`。
4. **样式只写 `scoped`**：全局样式、CSS 变量、跨页基础类只放在 `styles/global.css`。
5. 新增目录前先问：它属于上面哪一层？没有层归属的代码不要新建平行目录。

检查：

```bash
npm run audit:layers
```

工具会解析所有静态/动态 import，报告反向依赖与 src 内部循环依赖；有违规时退出码为 1。

## UI token 使用规则

设计 token 定义在 `styles/global.css` 的 `:root`：

| 类别 | token | 值 |
|--|--|--|
| 间距 | `--sp-hair` / `--sp-1` … `--sp-8` | 2 / 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48 px |
| 大间距 | `--space-56` … `--space-240` | 56 / 64 / 72 / 80 / 88 / 96 / 104 / 112 / 144 / 152 / 160 / 240 px |
| 行高 | `--leading-xs` … `--leading-display-3` | 1.6667 / 1.5714 / 1.5 / 1.4 / 1.3333 / 1.2667 / 1.2105 / 1.1739 / 1.1429 / 1.1176 |
| 圆角 | `--radius-2` … `--radius-24` / `--radius-pill` / `--radius-circle` | 2/4/6/8/12/16/24px / 999px / 50% |
| 字号 | `--text-xs` … `--text-3xl` / `--text-display-1…3` | 12 / 14 / 16 / 20 / 24 / 30 / 38 / 46 / 56 / 68 px |
| 控件高度 | `--control-height-xs` … `--control-height-lg` | 24 / 32 / 40 / 44 / 48 px |
| 图标 | `--icon-sm` … `--icon-xl` | 16 / 20 / 24 / 32 px |
| 布局 | `--layout-max-mobile` / `--layout-max` / `--layout-gutter` | 480 / 1080 / 16 px |
| 颜色 | `--brand` / `--ink` / `--paper` / `--line` / `--good` … | 见 `global.css` |

约定：

- 2026-12-11 已完成间距吸附：2–48px 1126 处 + >48px 19 处（按 8px 网格）；
  1px 描边微调、负 margin 保留。
- 2026-12-11 已完成字号统一：754 处收敛到 Ant v6 推导的 12/14/16/20/24/30/38/46/56/68 十档；
  大数字/装饰字使用 `--text-display-*`；行高 111 处、圆角 336 处同步 token 化。
- 2026-12-11 已完成控件与图标统一：45 处按钮高度收敛到 `--control-height-*`（24/32/40/44/48），
  266 处图标尺寸收敛到 `--icon-*`（16/20/24/32）；76px 上传占位与 >40px 装饰图登记豁免。
- 新代码的 `margin / padding / gap` 必须用 `--sp-*`；`font-size` 优先用 `--text-*`；
  按钮 `height / min-height` 用 `--control-height-*`；图标用 `--icon-*`；主题色用颜色 token。
- 需要临时例外时写在同一行：

```css
.foo { margin-top: 18px; } /* stylelint-disable-line scale-unlimited/declaration-strict-value -- 对齐背景图网格 */
```

- 等值 token 化：`npm run tokenize:exact`（预演）/ `npm run tokenize:exact:apply`（写入），不改像素。
- 间距吸附：`npm run snap:spacing`（预演）/ `npm run snap:spacing:apply`（写入），规则见
  `tools/spacing-rules.mjs`。
- 字号吸附：`npm run snap:font`（预演）/ `npm run snap:font:apply`（写入），规则见
  `tools/font-rules.mjs`。
- 行高吸附：`npm run snap:leading` / `:apply`；圆角吸附：`npm run snap:radius` / `:apply`。
- 控件高度吸附：`npm run snap:control` / `:apply`；图标吸附：`npm run snap:icon` / `:apply`。

## 验证入口

```bash
npm run build           # 构建
npm run lint:css        # 0 error / 0 warning
npm run audit:spacing   # 8pt 间距审计（有违规退出码 1）
npm run audit:font      # 字号审计（有违规退出码 1）
npm run audit:leading   # 行高审计
npm run audit:radius    # 圆角审计
npm run audit:control   # 控件高度审计
npm run audit:icon      # 图标尺寸审计
npm run audit:layers    # 分层依赖 / 循环依赖
npm run verify:ui       # lint:css + spacing/font/leading/radius/control/icon/layers
```
