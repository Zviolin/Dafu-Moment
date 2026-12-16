# 19 · Android 返回键修复（v1.0.10）

> 日期：2026-12-16
> 问题：手机端 APK（v1.0.9）在任意页面按系统返回键，App 直接退出。
>
> **归档说明**：本文是单次缺陷修复记录，不是通用规范；统一规范以 `开发文档/01–15` 与 `AGENTS.md` 为准。

## 根因

- Capacitor 6 的 `BridgeActivity` 不拦截系统返回键；只有注册了 `@capacitor/app` 的 `backButton` 监听，原生层才会把返回事件交给 WebView（`AppPlugin.handleOnBackPressed`）。
- v1.0.9 的 APK 里 `assets/capacitor.plugins.json` 为 `[]`，前端也没有任何 `@capacitor/app` 调用 → 返回键走 Activity 默认行为 `finish()`，一按即退出。
- 另：交付目录 `code/frontend/android` 原生工程此前缺失，本次从源仓库 `codehub版` 补回。

## 修复

- 新增依赖 `@capacitor/app@^6.0.3`，`npx cap sync android` 后 `capacitor.plugins.json` 注册 `AppPlugin`。
- 新增 `src/plugins/native-back.js`（`main.js` 在 `app.mount` 后调用 `install_native_back(router)`），仅 Android 原生壳生效，按以下顺序处理返回键：
  1. 有可见的 Element Plus 遮罩层（`.el-overlay` 计算样式非 `display:none`）→ 派发 Esc，由最上层 focus-trap 关闭对话框/抽屉/确认框（`alert` 默认 `closeOnPressEscape:false`，不响应，属预期）；
  2. 有自定义遮罩弹层（`.fp-mask/.sd-mask/.share-mask/.pd-mask/.skin-mask/.mgr-mask/.mask`）→ 派发 Esc 关闭；
  3. `history.state.back` 存在 → `router.back()` 返回上一页；
  4. 根入口 → 2 秒内再按一次才 `App.exitApp()`，首次提示「再按一次退出大福食刻」。
- 新增 `src/utils/escape.js`（`use_escape_close`），给此前没有 Esc 监听的自定义遮罩补上关闭：
  搜索弹窗、食堂/档口分享弹窗、足迹「当日食集」弹窗、宠物装扮弹窗、转盘候选弹窗。
  （筛选面板、宠物档案浮层原有 Esc 监听，未改。）

## 验证

- `npm run lint`、`npm run verify:ui` 全部通过（分层检查 90 文件 / 235 依赖无违规）。
- 用 Playwright + 真实 `native-bridge.js` 模拟 Android 桥（假 `androidBridge` 回发 `backButton` 事件），11/11 通过：
  监听已注册；根入口首次返回提示不退出、二次返回调用 `exitApp`；`/circle` 返回首页；搜索弹窗/自定义遮罩按返回关闭且页面不变；AI 侧边抽屉按返回关闭且留在 `/ai`；多级历史 `/search → /circle → /` 逐级返回后再按仅提示不退出。
- 构建：`npm run build`（注入线上 `VITE_API_BASE/VITE_ASSET_BASE/VITE_SITE_ORIGIN`）→ `npx cap sync android` → `gradlew assembleRelease`。
  - 包名 `online.zviolin.dafushike`，versionCode 111 / versionName 1.0.10；
  - 签名证书 SHA-256 `faa1ec7e…66b0e5`，与 v1.0.9 一致，可覆盖安装；
  - APK 内含 `@capacitor/app` 的 `AppPlugin`（dex 已核对）、`capacitor.plugins.json` 已注册、bundle 含「再按一次退出」与线上 API 地址。
- 真机未连接（`adb devices` 为空），返回键行为为浏览器内模拟原生桥验证。

## 产物

- `code/app/DaFuShiKe-Capacitor-v1.0.10.apk`（73,871,819 字节，SHA-256 `c50f04e8…7373`）；v1.0.9 保留。
- 注：v1.0.10 随后被 v1.0.11 取代（见 20 号记录），交付目录只保留 v1.0.11 与 v1.0.9。
- `code/frontend/android/` 原生工程补回交付目录（不含 `.gradle`、`build`、`assets/public`，可由 `npx cap sync android` 重建）。
