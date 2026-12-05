/**
 * 本轮改动的视觉抽查截图（共建页五态 / 我的页分组 / 统一顶栏）
 * 用法：node shots-consolidation.mjs   输出到 ../tmp-shots-consolidation/
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { chromium_exe } from './_playwright-exe.mjs';

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const OUT = path.resolve('..', 'tmp-shots-consolidation');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: chromium_exe() });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

// 登录态：用演示账号（注册接口有 5 次/时 限流，反复跑会把自己锁住）
const cap = (await (await fetch(`${BASE}/api/auth/captcha`)).json()).data;
const reg = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        username: 'zhangwl', password: '123456',
        captchaId: cap.captchaId, captchaCode: cap.debugCode,
    }),
})).json();
if (!reg.data?.token) throw new Error(`登录失败：${reg.msg || 'unknown'}`);
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.evaluate(([tk, u]) => {
    localStorage.setItem('fk_token', tk);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [reg.data.token, reg.data.user]);

/**
 * 截图并等待入场动画结束
 * @param {string} url 目标地址
 * @param {string} name 文件名
 */
async function shot(url, name) {
    await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
    console.log('  ', name);
}

console.log('截图中…');
await shot('/contribute', '01-contribute-point');
await shot('/contribute?type=dish', '02-contribute-dish');
await shot('/contribute?type=vendor', '03-contribute-vendor');
await shot('/me', '04-me-groups');
await shot('/collection', '05-page-header');

await browser.close();
console.log('输出目录：', OUT);
