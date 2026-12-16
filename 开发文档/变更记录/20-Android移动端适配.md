# 20 · Android 移动端适配（v1.0.11）

> 日期：2026-12-16
> 目标：把「网页能用的功能在 APK 里也要能用」逐项补齐 —— 剪贴板、保存图片/导出、分享链接、
> 画布图片跨域、外链打开、状态栏/软键盘/深色模式等。
>
> **归档说明**：本文是单次适配落地记录，不是通用规范；统一规范以 `开发文档/01–15` 与 `AGENTS.md` 为准。

## 审计结论（APK 与 Web 的差异点）

| 能力 | Web | APK（v1.0.10 及以前） | 本次处理 |
|--|--|--|--|
| 复制到剪贴板 | `navigator.clipboard` / `execCommand` | WebView 内可能被拒、不稳定 | 原生壳走 `@capacitor/clipboard` |
| 保存图片/导出文件（成就卡、手账 PNG、饭BTI 海报、个人数据 JSON） | `<a download>` 下载 | WebView 无 DownloadListener，点击无反应 | 原生壳写缓存 → `@capacitor/share` 系统分享面板 |
| 分享链接（食堂/档口/动态/用户主页） | `location.href` 即线上地址 | `location.origin` 是 `https://localhost`，复制出去打不开 | 改用 `site_url()` 拼线上域名 |
| 手账自定义背景（内联样式 `url()`） | 同源 | 未经过 `asset-base` 改写，`/img/` 404 | 模板与组件改用 `abs_url()` |
| 画布导出含线上图片 | 同源 | 跨域图片污染 canvas，`toBlob` 抛错 | `new Image()` 加 `crossOrigin='anonymous'` |
| `target="_blank"` 外链（AI 供应商控制台/文档） | 新标签打开 | WebView 未实现 `onCreateWindow`，点击无反应 | 原生壳拦截，当前窗口跳转由 Capacitor 交给系统浏览器 |
| `ElMessageBox.alert` | 点按钮关闭 | `closeOnPressEscape:false`，返回键关不掉 | 显式 `closeOnPressEscape: true` |
| 状态栏/导航栏颜色 | — | 默认靛蓝/黑色，与暖纸主题突兀 | 主题改 `Theme.AppCompat.Light.NoActionBar` + 暖纸色 + 浅色图标；`backgroundColor:#FAF4E3` |
| 系统深色模式 | 固定浅色 | `DayNight` 主题可能强制变暗 | 固定 `Light` 父主题 + `forceDarkAllowed=false` |
| 软键盘弹出 | 浏览器处理 | 默认 `adjustPan`，输入框可能被挡 | `windowSoftInputMode="adjustResize"` |

> 地图（`tile-map.vue`）本身是自绘瓦片 + 高德栅格底图直连 HTTPS，不依赖高德 JS Key，APK 内可用（已核对线上环境无 Key 也能出图）。
> 图片 `<img src>` / `setAttribute('src')` 的 `/img/`、`/preset-cover/` 改写沿用 v1.0.9 的 `asset-base.install_asset_rewrite()`。

## 代码改动

- 新增 `src/utils/clipboard.js`：`copy_text(text)`，顺序 原生 `Clipboard.write` → `navigator.clipboard` → 临时 textarea + `execCommand`。
- 新增 `src/utils/save-file.js`：`save_blob(blob, filename, opts)`，原生壳 `Filesystem.writeFile(Directory.Cache)` → `Share.share({ files })`；Web 端保持 `<a download>`。用户取消分享返回 `'canceled'` 不算失败。
- `src/utils/asset-base.js`：新增 `abs_url(u)`（任意 `/` 开头站内路径补 `VITE_ASSET_BASE`）与 `site_url(path)`（拼 `VITE_SITE_ORIGIN`，Web 端回退 `location.origin`）。
- 剪贴板统一替换：`achievements-view`、`canteen-detail-view`、`station-detail-view`、`post-detail-view`、`user-profile-view`、`mbti-view`。
- 下载统一替换：`share-card.vue`（成就卡）、`journal-editor-view.vue`（手账 PNG）、`mbti-view.vue`（饭BTI 海报）、`me-view.vue`（个人数据 JSON）。
- 手账背景 `abs_url`：`journal-editor-view.vue`、`journal-detail-view.vue`、`journal-mini.vue`。
- `crossOrigin='anonymous'`：`journal-editor-view.load_img`、`share-card.load_img`、`mbti-view.draw_poster`。
- `src/plugins/native-back.js`：增加 `a[target="_blank"]` 点击接管（仅原生壳）。
- `login-view.vue` / `settings-view.vue`：三处 `ElMessageBox.alert` 加 `closeOnPressEscape: true`。
- Android 原生：
  - 新增 `res/values/colors.xml`（`app_page #FAF4E3` / `app_paper #FFFDF5` / `app_brand #C98A1E`）；
  - `res/values/styles.xml`：`AppTheme.NoActionBar` 改 `Theme.AppCompat.Light.NoActionBar` + 状态栏/导航栏暖纸色 + 浅色图标 + `forceDarkAllowed=false`；启动主题同步状态栏色；
  - `AndroidManifest.xml`：`windowSoftInputMode="adjustResize"`；
  - `capacitor.config.json`：`backgroundColor: "#FAF4E3"`；
  - 依赖新增 `@capacitor/clipboard@^6.0.3`、`@capacitor/filesystem@^6.0.4`、`@capacitor/share@^6.0.4`。
- `eslint.config.mjs`：忽略 `android/**`（Capacitor 同步的构建产物不参与前端 lint），globals 补 `FileReader`。

## 验证

- `npm run lint`、`npm run verify:ui` 全部通过（分层检查无反向/循环依赖）。
- Playwright 模拟原生桥（真实 `native-bridge.js` + 假 `androidBridge`）13/13 通过：
  - `abs_url` 站内补线上域名、外链原样返回；`site_url` 生成 `https://dafu-moment.zviolin.online/...`；
  - `copy_text` Web 走 `navigator.clipboard`、拒绝时走 `execCommand` 兜底；原生走 `Clipboard.write`；
  - `save_blob` Web 触发 `<a download>`；原生 `Filesystem.writeFile`（`Directory.CACHE`、base64 内容正确）→ `Share.share`（`files:['file:///cache/…']`、title 正确）；
  - 原生壳 `target="_blank"` 链接被接管并跳转；原生壳返回键链路（v1.0.10 的 11 项）不受影响。
- APK 构建与核对：
  - 包名 `online.zviolin.dafushike`，versionCode 112 / versionName 1.0.11；
  - 签名证书 SHA-256 `faa1ec7e…66b0e5`，与 v1.0.9 一致，可覆盖安装；
  - `capacitor.plugins.json` 注册 App / Clipboard / Filesystem / Share 四个插件，dex 含对应 Plugin 类；
  - `aapt2 dump`：`windowSoftInputMode=adjustResize(0x10)`、`app_page=#FAF4E3`、`app_paper=#FFFDF5`，主题父级 `Theme.AppCompat.Light.NoActionBar`；
  - 权限仍只有 `INTERNET`（Filesystem 仅写应用缓存目录，不需要存储权限）。
- 真机未连接（`adb devices` 为空）；原生行为为模拟桥验证，未在实机点按。

## 产物

- `code/app/DaFuShiKe-Capacitor-v1.0.11.apk`（73,888,138 字节，SHA-256 `b812db5c…446e`）；v1.0.9 保留，v1.0.10 已被本版取代。
