/**
 * Android 硬件返回键处理（Capacitor App 插件）
 *
 * 背景：Capacitor 6 的 BridgeActivity 默认不拦截系统返回键，未注册 backButton 监听时
 * 按返回键会直接走 Activity 默认行为 finish() —— 在任何页面按一次返回，App 就整个退出。
 *
 * 处理顺序（与常见 Android App 一致）：
 *   1. Element Plus 弹层（对话框 / 抽屉 / 确认框）可见 → 转成 Esc，由最上层 focus-trap 关闭；
 *   2. 自定义遮罩弹层（筛选面板 / 搜索弹窗 / 分享 / 宠物档案 / 装扮 / 候选）可见 → 转成 Esc 关闭；
 *   3. 应用内还有上一页（vue-router 历史栈 state.back 存在）→ router.back()；
 *   4. 已在根入口 → 2 秒内再按一次才退出，避免误触直接杀进程。
 *
 * 仅 Android 原生壳生效，Web 端 install_native_back 直接返回。
 */
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ElMessage } from 'element-plus';

/** 根入口二次确认退出的提示文案 */
const EXIT_HINT = '再按一次退出大福食刻';
/** 根入口二次确认退出的时间窗（毫秒） */
const EXIT_WINDOW = 2000;
/** 自定义遮罩弹层选择器（均监听 Esc 关闭） */
const CUSTOM_OVERLAY = '.fp-mask, .sd-mask, .share-mask, .pd-mask, .skin-mask, .mgr-mask, .mask';

/**
 * 是否存在可见的 Element Plus 遮罩层（v-show 隐藏的 overlay 计算样式为 display:none）
 * @returns {boolean}
 */
function has_visible_el_overlay() {
    const list = document.querySelectorAll('.el-overlay');
    for (const el of list) {
        if (window.getComputedStyle(el).display !== 'none') return true;
    }
    return false;
}

/**
 * 派发一次 Esc 键盘事件（document 上派发可同时到达 document 与 window 的监听器）
 * @returns {void}
 */
function press_escape() {
    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
    }));
}

/**
 * 安装 Android 返回键监听（重复调用只注册一次）
 * @param {import('vue-router').Router} router - 应用路由实例
 * @returns {void}
 */
let installed = false;
export function install_native_back(router) {
    if (installed) return;
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    installed = true;

    let last_back = 0;

    App.addListener('backButton', () => {
        // 1. Element Plus 弹层：转 Esc，由最上层 focus-trap 关闭（closeOnPressEscape=false 的 alert 不响应，需点确认）
        if (has_visible_el_overlay()) {
            press_escape();
            return;
        }
        // 2. 自定义遮罩弹层：转 Esc 关闭
        if (document.querySelector(CUSTOM_OVERLAY)) {
            press_escape();
            return;
        }
        // 3. 应用内路由返回：历史栈里有上一页才回退（首屏 state.back 为 null）
        const state = window.history.state;
        if (state && state.back) {
            router.back();
            return;
        }
        // 4. 根入口：二次确认后退出
        const now = Date.now();
        if (now - last_back < EXIT_WINDOW) {
            last_back = 0;
            App.exitApp();
            return;
        }
        last_back = now;
        ElMessage({ message: EXIT_HINT, type: 'info', duration: EXIT_WINDOW });
    });

    // 外链（target="_blank"，如 AI 供应商控制台/文档）：WebView 未实现 onCreateWindow，
    // 默认点击无反应。原生壳改为当前窗口跳转，由 Capacitor 的 shouldOverrideUrlLoading
    // 交给系统浏览器打开（非本应用域名的 URL 一律外部打开）。
    document.addEventListener('click', (e) => {
        const a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
        if (!a) return;
        const href = a.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(href)) return;
        e.preventDefault();
        window.location.href = href;
    });
}
