# 15 · 完整设计 Token 规则（Ant Design 对齐）

> 日期：2026-12-11
> 目标：把前端所有**数值型视觉尺度**收敛为 Ant Design 风格的 token 体系：
> 间距、字号、行高、圆角、控件高度、图标尺寸；颜色沿用既有单一主色 + 语义色 + 中性色体系（已符合 Ant 思路）。
> 所有改动只作用于样式层，不改接口、路由、组件逻辑与功能。

## 一、来源

| 类别 | 来源 | 说明 |
|--|--|--|
| 字号 | **Ant Design v6.7.3** `components/theme/themes/shared/genFontSizes.js` | 以 14 为基准，按 `e^(i/5)` 推导 12/14/16/20/24/30/38/46/56/68 |
| 行高 | Ant v6 `lineHeight=(fontSize+8)/fontSize` | 12→1.6667 … 68→1.1176 |
| 圆角 | Ant `borderRadius=6 / LG=8 / SM=4 / XS=2` + 项目容器档 12/16/24 | 胶囊 999px、正圆 50% 单独 token |
| 间距 | Ant 4pt 网格；组件间距用 8pt 阶梯，>48px 用 8px 网格 | 组件 2–48，页面偏移 56–240 |
| 控件高度 | Ant `controlHeight=32 / LG=40 / SM=24` + 44 触屏热区 + 48 特大按钮 | 与 Element Plus small/default/large 32 对齐 |
| 图标尺寸 | Ant `fontSizeIcon=16`、`Icon` 组件 24/32 档 | 16/20/24/32 四档 |
| 颜色 | Ant 单一主色 + Success/Warning/Error + 中性色 | 项目 `--brand / --good / --warn / --bad / --ink…` 已满足 |

> 本地旧摘要曾把字号高段简化为 28/36；本轮已按 Ant 源码校正为 30/38，并补齐 46/56/68。

## 二、间距 token

组件间距（`--sp-*`）：

```
2(描边) / 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48
```

页面级大间距（`--space-*`，8px 网格）：

```
56 / 64 / 72 / 80 / 88 / 96 / 104 / 112 / 144 / 152 / 160 / 240
```

规则：

- 2–48px 就近吸附，正好居中取较大档；1px 保留为 hairline 微调。
- >48px 按 8px 网格就近吸附（`.5` 向上），用于 tabbar 让位、首屏留白等整页偏移。
- 负值保留（布局补偿），不参与吸附。
- `npm run audit:spacing` 必须为 0 违规；`npm run snap:spacing` 可预演。

## 三、字号与行高

| 字号 token | 值 | 行高 token | 行高 |
|--|--|--|--|
| `--text-xs` | 12px | `--leading-xs` | 1.6667 |
| `--text-sm` | 14px | `--leading-sm` | 1.5714 |
| `--text-base` | 16px | `--leading-base` | 1.5 |
| `--text-lg` | 20px | `--leading-lg` | 1.4 |
| `--text-xl` | 24px | `--leading-xl` | 1.3333 |
| `--text-2xl` | 30px | `--leading-2xl` | 1.2667 |
| `--text-3xl` | 38px | `--leading-3xl` | 1.2105 |
| `--text-display-1` | 46px | `--leading-display-1` | 1.1739 |
| `--text-display-2` | 56px | `--leading-display-2` | 1.1429 |
| `--text-display-3` | 68px | `--leading-display-3` | 1.1176 |

规则：

- 同一规则内已有 `font-size: var(--text-*)` 时，`line-height` 必须使用对应的 `var(--leading-*)`；
  `1 / 0 / normal / inherit` 保留。
- 无 `font-size` 的控件高度类 `line-height`（如地图控件 30px）保留并登记例外。
- `npm run audit:font` / `npm run audit:leading` 必须为 0 违规。

## 四、圆角 token

| token | 值 |
|--|--|
| `--radius-2` / `--radius-4` / `--radius-6` / `--radius-8` | 2 / 4 / 6 / 8px |
| `--radius-12` / `--radius-16` / `--radius-24` | 12 / 16 / 24px |
| `--radius-pill` | 999px（胶囊） |
| `--radius-circle` | 50%（正圆） |
| `--radius` / `--radius-sm` | 语义别名：12px / 8px |

规则：`border-radius` 只允许 `--radius-*` 或 `0`；`inherit` 用于伪元素继承父级圆角。
`npm run audit:radius` 必须为 0 违规。

## 五、控件高度 token

| token | 值 | 典型用途 |
|--|--|--|
| `--control-height-xs` | 24px | 小号标签按钮、紧凑图标按钮（Ant SM） |
| `--control-height-sm` | 32px | 默认按钮、输入框、筛选 chip（Ant 默认） |
| `--control-height-md` | 40px | 主操作按钮、返回/分享圆钮（Ant LG） |
| `--control-height-touch` | 44px | 触屏最小点击热区（iOS HIG） |
| `--control-height-lg` | 48px | 底部主 CTA、特大按钮 |

规则：

- 按钮类选择器（`btn / button / submit / op-btn / action / back / tab / chip / pill …`）的
  `height` / `min-height` 只允许 `var(--control-height-*)` 或非 px 值。
- <24px 向上取 24；24–48 就近、居中取大；≥60px 视为容器/占位块（如上传占位 76px），不强制。
- `--el-component-size-small / -size / -size-large` 已映射到 24 / 32 / 40，Element Plus 组件与自定义按钮同高。
- `npm run audit:control` 必须为 0 违规；`npm run snap:control` 可预演。

## 六、图标尺寸 token

| token | 值 | 典型用途 |
|--|--|--|
| `--icon-sm` | 16px | 行内箭头、次级提示图标（Ant `fontSizeIcon`） |
| `--icon-md` | 20px | 按钮内图标、列表项图标 |
| `--icon-lg` | 24px | tabbar、工具栏、标题前缀 |
| `--icon-xl` | 32px | 功能入口、空状态大图标（Ant Icon 大档） |

规则：

- 覆盖三类写法：模板 `<el-icon :size="N">`、`<svg width/height="N">`、图标类选择器 CSS `width/height`。
- 5–40px 就近吸附、居中取大；>40px 视为插画/装饰图（如宠物立绘），不强改。
- 头像、封面、地图、搜索框、滚动条、banner、logo 等非图标元素排除。
- `npm run audit:icon` 必须为 0 违规；`npm run snap:icon` 可预演。

## 七、本轮实际写入

| 类别 | 文件 | 处数 | 说明 |
|--|--|--|--|
| 等值 token 化 | 65 | 1269 | 间距 935 + 字号 236 + 主题色 98 |
| 间距吸附（2–48） | 60 | 1126 | 10→12、6→8、14→16 等 |
| 大间距（>48） | 15 | 19 | 60→64、90→88、100→104、140→144、150→152、74→72 等 |
| 字号统一 | 65 + 5 | 754 | 正文 747 + 展示型 7 |
| 行高统一 | 46 + 5 | 111 | 106 条规则自动 + 5 处无字号规则手工 |
| 圆角统一 | 60 + 2 | 336 | 82 吸附 + 251 等值 + 2 处模板内联 + 1 个 0 |
| 控件高度统一 | 25 | 45 | 28 吸附 + 17 等值；1 处 76px 上传占位豁免 |
| 图标尺寸统一 | 43 | 266 | 176 吸附 + 90 等值；4 处 >40px 装饰图豁免；审计共 230 处 |

## 八、验证（2026-12-11）

| 项 | 结果 |
|--|--|
| `npm run build` | ✅ 通过（6.79s） |
| `npm run lint` | ✅ 0 error |
| `npm run lint:css` | ✅ 0 error / 0 warning |
| `npm run audit:spacing` | ✅ 0 违规 |
| `npm run audit:font` | ✅ 0 违规、0 裸 px |
| `npm run audit:leading` | ✅ 0 违规 |
| `npm run audit:radius` | ✅ 0 违规、0 裸 px |
| `npm run audit:control` | ✅ 0 违规 |
| `npm run audit:icon` | ✅ 230 处检查、0 违规 |
| `npm run audit:layers` | ✅ 0 反向依赖 / 0 循环依赖 |
| 浏览器截图 | ✅ 42 条路由（390px）+ 11 张 360/768/1280 补充，共 53 张；无横向溢出 |
| 控制台 | ✅ 无 JS 异常；仅有测试数据缺图的 404 |

截图证据：`tmp-shots-buttons/`（最终 53 张 + `meta.json`）。

## 九、备份

| 阶段 | 目录 |
|--|--|
| 最初完整备份 | `code/backups/frontend-20261211-141606/` |
| 间距吸附前 | `code/backups/frontend-pre-snap-20261211-144858/` |
| 字号统一前 | `code/backups/frontend-pre-font-20261211-153926/` |
| 展示字号前 | `code/backups/frontend-pre-display-20261211-162900/` |
| 行高统一前 | `code/backups/frontend-pre-leading-20261211-165343/` |
| 圆角统一前 | `code/backups/frontend-pre-radius-20261211-165535/` |
| 控件高度前 | `code/backups/frontend-pre-control-20261211-181630/` |
| 图标尺寸前 | `code/backups/frontend-pre-icon-20261211-182251/` |

## 十、工具入口

```bash
npm run verify:ui          # lint:css + spacing/font/leading/radius/control/icon/layers 全量检查
npm run audit:spacing      # 间距
npm run audit:font         # 字号
npm run audit:leading      # 行高
npm run audit:radius       # 圆角
npm run audit:control      # 控件高度
npm run audit:icon         # 图标尺寸
npm run audit:layers       # 分层依赖
npm run snap:spacing       # 间距预演
npm run snap:font          # 字号预演
npm run snap:leading       # 行高预演
npm run snap:radius        # 圆角预演
npm run snap:control       # 控件高度预演
npm run snap:icon          # 图标尺寸预演
```

## 十一、边界（诚实说明）

- **颜色**未改色值；项目现有单一主色 + 语义色 + 中性色已满足 Ant 的色彩结构要求。
- **例外项**：1 处 76px 上传占位块按容器处理；4 处 >40px 插画/装饰图（宠物、空状态）不参与图标吸附。
- 行高统一会改变部分多行文本的密度；已通过 53 张截图确认无溢出、无文字裁切。
