/**
 * 应用实例引用（给路由守卫用）
 *
 * 为什么需要它：后台专属组件（表格 / 单选 / 图片，约 200 kB）不能注册在入口，
 * 否则所有访客都要为后台功能付流量。路由守卫在进入 /admin 前按需注册，
 * 但守卫拿不到 Vue 应用实例（Vue Router 4 不暴露 app 引用），所以由 main.js 存一份。
 */
let app_instance = null;

/**
 * 保存应用实例（main.js 在 mount 前调用）
 * @param {import('vue').App} app - Vue 应用实例
 */
export function set_app(app) {
    app_instance = app;
}

/**
 * 取应用实例
 * @returns {import('vue').App|null}
 */
export function get_app() {
    return app_instance;
}
