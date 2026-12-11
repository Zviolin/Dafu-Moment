# 大福食刻 · Vue 网页打包成 Android APK（Capacitor 方案）

> 一句话总结：**不重写一套 uni-app，直接把现有 Vue3 工程的 `dist` 内置进 Capacitor 的 Android 壳**，界面与网页 100% 一致，数据走线上后端。

---

## 1. 方案选型

| 方案 | 结论 |
|---|---|
| uni-app 重写 | ❌ 界面差异大，等于重做，已废弃并清理 |
| uni-app web-view 套壳 | ❌ 只是网页浏览器，体验差 |
| **Capacitor 打包** | ✅ 采用。原样加载 Vue 构建产物，可离线打开页面框架 |

核心原理：Capacitor 把 `dist/` 放进 APK 的 `assets/public/`，启动后由内部 WebView 以 `https://localhost` 为源加载，因此是**真离线包**（不是在线套壳）。

---

## 2. 环境与版本

| 项 | 值 |
|---|---|
| JDK | 17（`D:\Apps\Java\jdk-17`） |
| Android SDK | `D:\Apps\Android\sdk`（platform 34 + build-tools 34.0.0） |
| Gradle | 8.2.1（腾讯镜像） |
| AGP | 8.2.1 |
| compileSdk / targetSdk / minSdk | 34 / 34 / 22 |
| Capacitor | 6.2.3 |
| 前端 | Vue 3 + vue-router 4 + Element Plus + Vite 5 |

---

## 3. 工程改造点（只需做一次）

### 3.1 新增 `frontend/capacitor.config.json`

```json
{
  "appId": "online.zviolin.dafushike",
  "appName": "大福食刻",
  "webDir": "dist",
  "server": { "androidScheme": "https" },
  "android": { "allowMixedContent": false }
}
```

### 3.2 接口地址（关键）

App 内页面源是 `https://localhost`，原来的相对路径 `/api` 会打到本地必然失败。
`src/api/http.js`：

```js
baseURL: import.meta.env.VITE_API_BASE || '/api'
```

Web 环境不传变量仍是 `/api`（Nginx 反代），App 构建时注入线上地址。

### 3.3 静态资源绝对路径（关键）

项目里大量 `/img/xxx.jpg`、`/preset-cover/xxx.png` 直接写死绝对路径，逐个改模板不现实。
新增 `src/utils/asset-base.js`：在运行时重写 `HTMLImageElement.prototype.src` 的 setter 和 `Element.prototype.setAttribute`，把 `/img`、`/preset-cover` 自动补成线上域名；同时导出 `site_origin()` 供分享链接使用。
在 `src/main.js` 里 `createApp` 之前调用 `install_asset_rewrite()`。

> 线上后端 CORS 为 `*`，所以 App 内直连 `https://dafu-moment.zviolin.online` 不会有跨域问题。

### 3.4 Android 工程配置

| 文件 | 改动 |
|---|---|
| `android/local.properties` | `sdk.dir=D\:\\Apps\\Android\\sdk` |
| `android/gradle.properties` | `android.overridePathCheck=true`（工程在中文路径下，AGP 默认拒绝构建） |
| `android/gradle/wrapper/gradle-wrapper.properties` | 下载源换腾讯镜像 `gradle-8.2.1-all.zip` |
| `android/keystore.properties` | 指向 `../../app/keystore/dafushike.keystore`，alias `dafushike` |
| `android/app/build.gradle` | 新增 `signingConfigs.release`，release 用它签名；`versionCode/versionName` 在此维护 |

---

## 4. 打包步骤

### 4.1 构建前端并同步到原生工程

在 `code\frontend` 目录：

```powershell
$env:VITE_API_BASE='https://dafu-moment.zviolin.online/api'
$env:VITE_ASSET_BASE='https://dafu-moment.zviolin.online'
$env:VITE_SITE_ORIGIN='https://dafu-moment.zviolin.online'
npm run build
npx cap sync android
```

### 4.2 编译签名 APK

在 `code\frontend\android` 目录：

```powershell
$env:JAVA_HOME='D:\Apps\Java\jdk-17'
$env:ANDROID_HOME='D:\Apps\Android\sdk'
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
$env:Path="$env:JAVA_HOME\bin;$env:Path"
.\gradlew.bat assembleRelease
```

产物：`frontend\android\app\build\outputs\apk\release\app-release.apk`
复制到交付目录并改名：`code\app\DaFuShiKe-Capacitor-v1.0.11.apk`

---

## 5. 交付物与校验结果（v1.0.11）

| 项 | 值 |
|---|---|
| 包名 | `online.zviolin.dafushike` |
| 应用名 | 大福食刻 |
| versionCode / versionName | 112 / 1.0.11 |
| 签名证书 | 与原包同一张 `dafushike.keystore`（SHA-256 `faa1ec7e…66b0e5`），可覆盖升级 |
| 内置资源 | `assets/public` 约 500 个文件（含全部封面图） |
| 图标 / 启动图 | 包子 logo，底色 `#FAF4E3`，自适应图标 + 11 张横竖屏 splash |

校验方式：`apksigner verify` 验签 + `aapt dump badging` 核对包名/版本 + 从 APK 内解出图标与启动图肉眼确认。

> v1.0.11 适配：剪贴板/保存图片/外链/状态栏与软键盘（详见 `开发文档/变更记录/20-Android移动端适配.md`）；v1.0.10 已修复硬件返回键。
>
> v1.0.10 修复：Android 硬件返回键此前未接管，按一次直接退出应用。
> 现由 `@capacitor/app` 的 `backButton` 监听接管（`src/plugins/native-back.js`）：
> 先关闭可见的 Element Plus 弹层/自定义遮罩，有路由历史则返回上一页，根入口二次确认后才退出。

---

## 6. 图标与启动图怎么换

- 桌面图标：`android\app\src\main\res\mipmap-*dpi\ic_launcher.png`、`ic_launcher_round.png`、`ic_launcher_foreground.png`（5 档密度各一份）
- 自适应图标背景色：`res\values\ic_launcher_background.xml`
- 启动图：`res\drawable*\splash.png`（横竖屏共 11 张）
- 改完重新执行 4.2 即可

---

## 7. 踩过的坑（重要）

1. **中文路径报错**：`Your project path contains non-ASCII characters` → `android.overridePathCheck=true`。
2. **keystore 找不到**：`storeFile` 的相对路径基准是 `frontend/android`（rootProject），不是 `app/`，写 `../../app/keystore/dafushike.keystore`。
3. **覆盖安装失败**：新包 versionCode 必须大于已安装的旧包；每次发版记得 +1。
4. **图标没变**：只改 `mipmap-anydpi-v26` 的 XML 不够，还要换各密度 PNG，否则低版本/部分启动器仍是旧图。
5. **aapt 无法读取中文路径下的 APK**：先把 APK 复制到纯英文临时目录再 `dump badging`。
6. **接口全部失败**：忘了注入 `VITE_API_BASE`，App 内会请求 `https://localhost/api`。
7. **图片全部 404 空白**：忘了 `asset-base.js` 的路径改写。
8. 本机浏览器代理跑在独立网络空间，访问不了 `127.0.0.1` 的本地静态服务，本地预览请直接用浏览器打开，或直接装 APK 验证。

---

## 8. 目录速查

```
code\frontend\                     Vue 工程 + Capacitor 配置
  capacitor.config.json
  src\api\http.js                  VITE_API_BASE 注入点
  src\utils\asset-base.js          /img 等绝对路径改写
  android\                         原生工程（Gradle）
    keystore.properties            签名配置
    app\build.gradle               versionCode / signingConfigs
    app\src\main\res\              图标、启动图
code\app\
  DaFuShiKe-Capacitor-v1.0.11.apk  交付 APK（v1.0.9 保留）
  keystore\dafushike.keystore      签名证书（务必保留）
```

---

## 9. 日常发版流程

1. 改 `android/app/build.gradle` 的 `versionCode`（+1）、按需改 `versionName`
2. 执行 4.1（改过前端才需要，只改原生资源可跳过）+ 4.2
3. 把新 APK 复制到 `code\app\` 命名 `DaFuShiKe-Capacitor-vX.Y.Z.apk`
4. 直接用同签名覆盖安装
