/**
 * Element Plus 轻量出口（vite 里把 `element-plus` 精确指向本文件）
 *
 * 为什么需要它：
 * 项目里 47 个文件都写 `import { ElMessage } from 'element-plus'`。
 * 根包 `element-plus/es/index.mjs` 会把所有组件全部 import 进来（包括日期选择器、
 * 上传、穿梭框等一个都没用到的组件），打包器无法摇掉，产物固定 1 MB 左右。
 *
 * 做法：vite.config.js 里用精确别名（只匹配 `element-plus` 本身，不匹配子路径）
 * 把根包指向本文件。本文件只从各组件子路径取真正用到的部分再导出，
 * 因此 47 个文件的 import 一个字都不用改，体积却能掉下来。
 *
 * 新增用到的组件时：在本文件加一行导出 + 在 plugins/element-plus.js 的 PLUGINS 里注册。
 */
export { ElMessage } from 'element-plus/es/components/message/index.mjs';
export { ElMessageBox } from 'element-plus/es/components/message-box/index.mjs';
export { ElLoading } from 'element-plus/es/components/loading/index.mjs';
export { ElNotification } from 'element-plus/es/components/notification/index.mjs';
