/**
 * 复制文本到剪贴板（Web / Android APK 通用）
 *
 * 为什么需要：
 * - Android WebView（Capacitor 页面源 https://localhost）里 navigator.clipboard.writeText
 *   在部分机型/版本上会被拒绝，execCommand('copy') 也依赖选区、并不稳定；
 * - 原生壳走 @capacitor/clipboard 的 Clipboard.write，不依赖 WebView 权限与焦点。
 *
 * 顺序：原生壳 → navigator.clipboard（安全上下文）→ 临时 textarea + execCommand 兜底。
 *
 * @param {string} text - 要复制的文本
 * @returns {Promise<boolean>} 是否复制成功
 */
import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';

export async function copy_text(text) {
    const s = String(text ?? '');
    if (Capacitor.isNativePlatform()) {
        try {
            await Clipboard.write({ string: s });
            return true;
        } catch { /* 原生失败继续走 Web 兜底 */ }
    }
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(s);
            return true;
        }
    } catch { /* 走 execCommand 兜底 */ }
    try {
        const ta = document.createElement('textarea');
        ta.value = s;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, s.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch {
        return false;
    }
}
