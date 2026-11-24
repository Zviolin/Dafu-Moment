/**
 * Element Plus 按需注册（前台通用组件，入口 main.js 调用）
 *
 * 为什么按需：
 * - 全量引入时 element-plus 单独打成 1036 kB（gzip 339 kB），首屏必须下完才能渲染；
 * - 项目实际只用到 29 个组件 + ElMessage / ElMessageBox / v-loading。
 *
 * 为什么从 `element-plus/es/components/<name>` 逐个子路径 import：
 * 根包会把所有组件（日期选择器、上传、穿梭框…）全部 import 进来，打包器摇不掉。
 *
 * 分工：
 * - 本文件 = 前台通用组件（所有页面都可能用到），随入口包下发；
 * - element-plus-admin.js = 只有后台表格页用到的重组件，随后台路由懒加载，
 *   不占前台首屏（表格 + 单选 + 图片约 200 kB）。
 *
 * 新增组件时：前台用的加在本文件 CORE，后台用的加在 admin 文件；样式同步在 main.js 补一行。
 *
 * ⚠ 子组件靠父组件注册：
 * ElRadioButton / ElTableColumn / ElOption / ElTabPane 这类子组件的 install 是空函数
 * （withNoopInstall），单独 app.use(子组件) 不会注册任何东西。
 * 必须 app.use 它们的父组件（ElRadio / ElTable / ElSelect / ElTabs），由父组件一次性挂上。
 * 所以 CORE 里注册的既有父组件也有少量独立组件，但没有只注册子组件的写法。
 */
import { ElBadge } from 'element-plus/es/components/badge/index.mjs';
import { ElButton } from 'element-plus/es/components/button/index.mjs';
import { ElCheckbox } from 'element-plus/es/components/checkbox/index.mjs';
import { ElConfigProvider } from 'element-plus/es/components/config-provider/index.mjs';
import { ElDialog } from 'element-plus/es/components/dialog/index.mjs';
import { ElDrawer } from 'element-plus/es/components/drawer/index.mjs';
import {
    ElDropdown, ElDropdownItem, ElDropdownMenu,
} from 'element-plus/es/components/dropdown/index.mjs';
import { ElForm, ElFormItem } from 'element-plus/es/components/form/index.mjs';
import { ElIcon } from 'element-plus/es/components/icon/index.mjs';
import { ElInput } from 'element-plus/es/components/input/index.mjs';
import { ElInputNumber } from 'element-plus/es/components/input-number/index.mjs';
import { ElLoading } from 'element-plus/es/components/loading/index.mjs';
import { ElPagination } from 'element-plus/es/components/pagination/index.mjs';
import { ElPopover } from 'element-plus/es/components/popover/index.mjs';
import { ElOption, ElSelect } from 'element-plus/es/components/select/index.mjs';
import { ElSkeleton, ElSkeletonItem } from 'element-plus/es/components/skeleton/index.mjs';
import { ElSwitch } from 'element-plus/es/components/switch/index.mjs';
import { ElTabPane, ElTabs } from 'element-plus/es/components/tabs/index.mjs';
import { ElTag } from 'element-plus/es/components/tag/index.mjs';

/** 前台通用组件（含子组件，避免 <el-dropdown-item> 之类未注册） */
const CORE = [
    ElBadge, ElButton, ElCheckbox, ElConfigProvider, ElDialog, ElDrawer,
    ElDropdown, ElDropdownItem, ElDropdownMenu, ElForm, ElFormItem, ElIcon,
    ElInput, ElInputNumber, ElOption, ElPagination, ElPopover, ElSelect,
    ElSkeleton, ElSkeletonItem, ElSwitch, ElTabPane, ElTabs, ElTag,
    ElLoading,
];

/**
 * 注册前台通用组件
 * @param {import('vue').App} app - Vue 应用实例
 */
export function install_element_plus(app) {
    CORE.forEach((c) => app.use(c));
}
