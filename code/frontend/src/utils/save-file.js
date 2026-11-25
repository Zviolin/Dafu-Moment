/**
 * 保存 / 分享生成的文件（成就卡、手账 PNG、饭BTI 海报、个人数据 JSON）—— Web / Android APK 通用
 *
 * 为什么需要：
 * - Web 端 <a download> + blob URL 可触发浏览器下载；
 * - Android WebView 没有 DownloadListener，blob: 链接的 <a download> 不会产生任何文件，
 *   点击「保存图片」毫无反应。原生壳改为：@capacitor/filesystem 写入应用缓存目录 →
 *   @capacitor/share 调起系统分享面板（用户可「保存到相册」或发给好友）。
 *
 * @param {Blob} blob - 文件内容
 * @param {string} filename - 文件名（含扩展名）
 * @param {{ title?: string, text?: string }} [opts] - 分享面板标题 / 附带文案
 * @returns {Promise<'shared'|'downloaded'|'canceled'>} 原生调起分享面板为 'shared'（用户取消为 'canceled'），Web 为 'downloaded'
 */
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Blob → base64（去掉 dataURL 前缀）
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
function blob_to_base64(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => {
            const s = String(r.result || '');
            resolve(s.slice(s.indexOf(',') + 1));
        };
        r.onerror = () => reject(r.error || new Error('读取文件失败'));
        r.readAsDataURL(blob);
    });
}

/**
 * 保存文件：原生壳写缓存目录并调起系统分享面板；Web 端触发浏览器下载
 * @param {Blob} blob
 * @param {string} filename
 * @param {{ title?: string, text?: string }} [opts]
 * @returns {Promise<'shared'|'downloaded'|'canceled'>}
 */
export async function save_blob(blob, filename, opts = {}) {
    if (Capacitor.isNativePlatform()) {
        const data = await blob_to_base64(blob);
        const res = await Filesystem.writeFile({
            path: filename,
            data,
            directory: Directory.Cache,
            recursive: true,
        });
        try {
            await Share.share({
                title: opts.title || '大福食刻',
                text: opts.text || undefined,
                files: [res.uri],
                dialogTitle: opts.title || '保存或分享',
            });
            return 'shared';
        } catch (e) {
            // 用户在系统分享面板点了取消：不算失败
            if (String(e?.message || e).toLowerCase().includes('cancel')) return 'canceled';
            throw e;
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'downloaded';
}
