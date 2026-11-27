/**
 * Element Plus 后台专属组件（admin-layout.vue 里注册）
 *
 * 为什么单独一份：
 * 表格 / 单选 / 图片三件套约 200 kB（gzip 约 60 kB），前台一个页面都不用。
 * 放在入口会让所有访客为后台功能付费；放在这里，只有管理员进 /admin 才下载。
 *
 * ⚠ 子组件必须靠父组件注册：
 * Element Plus 的 ElTableColumn / ElRadioButton / ElRadioGroup / ElOption 等子组件的
 * install 是空函数（withNoopInstall），单独 app.use(子组件) 什么也不会发生。
 * 它们由父组件（ElTable / ElRadio / ElSelect）的 install 一次性注册进 app。
 * 所以这里注册的是「父组件」，不是「用到的每一个标签」。
 */
import { ElImage } from 'element-plus/es/components/image/index.mjs';
// 注册 ElRadio 时会把 ElRadioGroup / ElRadioButton 一起挂上；
// 只注册后两者是空操作（2026-12-14 踩过：内容治理页的单选组渲染成纯文字）
import { ElRadio } from 'element-plus/es/components/radio/index.mjs';
import { ElTable } from 'element-plus/es/components/table/index.mjs';

const ADMIN_COMPONENTS = [ElImage, ElRadio, ElTable];

/**
 * 注册后台专属组件
 * @param {import('vue').App} app - Vue 应用实例
 */
export function install_admin_components(app) {
    ADMIN_COMPONENTS.forEach((c) => app.use(c));
}
