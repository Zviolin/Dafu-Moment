/**
 * 自定义遮罩弹层的 Esc 关闭（筛选面板、搜索弹窗、分享/档案/装扮/候选等非 Element Plus 弹层共用）
 *
 * 为什么需要：Android 硬件返回键在 App 内由 native-back 插件统一转成 Esc 事件，
 * 自定义遮罩没有 Element Plus 的 focus-trap，必须自己监听 Esc 才能被返回键关闭。
 * Web 端键盘用户也受益：按 Esc 关闭当前弹层。
 *
 * 用法（setup 顶层调用）：
 *   use_escape_close(() => share_open.value, () => { share_open.value = false; });
 *
 * @param {() => boolean} is_open - 当前弹层是否可见
 * @param {() => void} close - 关闭回调
 * @returns {void}
 */
import { onMounted, onBeforeUnmount } from 'vue';

export function use_escape_close(is_open, close) {
    const on_key = (e) => {
        if (e.key === 'Escape' && is_open()) close();
    };
    onMounted(() => window.addEventListener('keydown', on_key));
    onBeforeUnmount(() => window.removeEventListener('keydown', on_key));
}
