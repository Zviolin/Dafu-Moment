/**
 * 前端入口：Pinia + Router + Element Plus（按需注册，见 plugins/element-plus.js）
 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
// 按需组件样式：只引入实际用到的 29 个组件，不再整包引 dist/index.css
import 'element-plus/es/components/base/style/css';
import 'element-plus/es/components/badge/style/css';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/config-provider/style/css';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/drawer/style/css';
import 'element-plus/es/components/dropdown/style/css';
import 'element-plus/es/components/form/style/css';
import 'element-plus/es/components/icon/style/css';
import 'element-plus/es/components/image/style/css';
import 'element-plus/es/components/input/style/css';
import 'element-plus/es/components/input-number/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/pagination/style/css';
import 'element-plus/es/components/popover/style/css';
import 'element-plus/es/components/radio/style/css';
// 子组件样式必须单独引：radio/style 只带 ElRadio 本体，单选按钮与单选组各在自己的目录下
import 'element-plus/es/components/radio-button/style/css';
import 'element-plus/es/components/radio-group/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/skeleton/style/css';
import 'element-plus/es/components/switch/style/css';
import 'element-plus/es/components/table/style/css';
import 'element-plus/es/components/tabs/style/css';
import 'element-plus/es/components/tag/style/css';
import App from './App.vue';
import router from './router';
import { install_element_plus } from './plugins/element-plus';
import { set_app } from './plugins/app-ref';
import { install_native_back } from './plugins/native-back';
import { install_asset_rewrite } from './utils/asset-base';
import './styles/global.css';

// App（Capacitor）内页面源为 https://localhost，需把 /img/* 等站点绝对路径改写为线上地址
install_asset_rewrite();

const app = createApp(App);
app.use(createPinia());
app.use(router);
install_element_plus(app);
// 路由守卫进 /admin 时要按需注册后台组件，需要拿到应用实例
set_app(app);
app.mount('#app');
// Android 原生壳：接管硬件返回键（弹层→关闭、有历史→返回上一页、根入口→二次确认退出）
install_native_back(router);

// 构建版本标记（诊断用）：控制台可核对当前标签页加载的是否为最新构建，防旧标签页跑旧代码误判
console.info('[大福食刻] 前端构建 r56 · 2026-10-10');
