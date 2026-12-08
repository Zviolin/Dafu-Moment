/**
 * 统一解析 Playwright 浏览器可执行文件路径。
 *
 * 背景（r94）：30 个走查脚本把 chromium 路径硬编码成
 *   ms-playwright/chromium-1208/chrome-win64/chrome.exe
 * 但 playwright 升级后本机装的是 chromium-1234，旧路径失效 →
 * 所有走查脚本在 browserType.launch 处直接抛 "executable doesn't exist"，
 * 一条断言都跑不出来（比断言失败更糟：会让人误以为"没测出问题"）。
 *
 * 修法：不再写死版本号，改为扫描 ms-playwright 目录，取实际安装的 chromium；
 * 找不到再回退到系统 Chrome（Windows 常见安装路径）。
 * 用法：const { chromium_exe } = require('./_playwright-exe.mjs') 或 import。
 */
import fs from 'fs';
import path from 'path';

/**
 * 扫描 ms-playwright 目录里已安装的 chromium 版本（版本号按数字倒序取最新）
 * @returns {string[]} 候选目录名，如 ['chromium-1234']
 */
function installed_chromium_dirs() {
    const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
    if (!fs.existsSync(root)) return [];
    let dirs = [];
    try {
        dirs = fs.readdirSync(root);
    } catch {
        return [];
    }
    return dirs
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => {
            const na = Number(a.split('-')[1]);
            const nb = Number(b.split('-')[1]);
            return nb - na;                       // 版本号大的排前面
        });
}

/**
 * 取 chromium 可执行文件路径；找不到返回 null（让 playwright 用自带的）
 * @returns {string|null}
 */
export function chromium_exe() {
    // 1) playwright 自带安装目录（优先最新版本）
    for (const d of installed_chromium_dirs()) {
        const p = path.join(
            process.env.LOCALAPPDATA || '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe',
        );
        if (fs.existsSync(p)) return p;
        // headless shell 变体
        const p2 = path.join(
            process.env.LOCALAPPDATA || '', 'ms-playwright', d, 'chrome-win', 'chrome.exe',
        );
        if (fs.existsSync(p2)) return p2;
    }
    // 2) 系统 Chrome / Edge 回退
    const fallbacks = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    for (const p of fallbacks) {
        if (fs.existsSync(p)) return p;
    }
    return null;
}

/** 保持与旧写法兼容：直接导出 EXE 常量名 */
export const EXE = chromium_exe();

export default chromium_exe;
