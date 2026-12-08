/**
 * r95 T-14 关注关系 Playwright 走查（W95 编号用例，node 直跑）
 * 运行：node tests/walkthrough-r95-follow.test.mjs
 * 前置：docker compose up -d --build（前端 http://localhost:8095，后端 DEBUG=true）
 * 覆盖：关注 → 关注态回读 → 重复关注幂等 → 取关 → 未关注再取关 404 → 再次关注复活
 * 幂等：开跑前按 follow-status 复位为未关注；仅使用种子学生 zhangwl 登录一次，避开登录限流
 */
import { chromium_exe } from './_playwright-exe.mjs';
import { chromium } from 'playwright-core';
import fs from 'fs';

const BASE = 'http://localhost:8095';
const EXE = chromium_exe();
const OUT = 'C:\\Users\\Zviolin\\AppData\\Local\\Temp\\lb-e2e';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let pass = 0, fail = 0;

/**
 * 登记一个走查用例
 * @param {string} id - W95-x
 * @param {string} desc
 * @param {Function} fn
 */
async function case_w(id, desc, fn) {
    try {
        await fn();
        pass++;
        results.push({ id, desc, ok: true });
        console.log(`  [PASS] ${id} ${desc}`);
    } catch (e) {
        fail++;
        results.push({ id, desc, ok: false, msg: String(e.message || e).slice(0, 200) });
        console.log(`  [FAIL] ${id} ${desc} -> ${String(e.message || e).slice(0, 200)}`);
    }
}

/** 断言 */
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

/** 走查样本：user 9（他人主页，关注目标）；种子学生 zhangwl（id=2，密码 123456） */
const TARGET_ID = 9;
const SEED_USER = 'zhangwl';
const SEED_PWD = '123456';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();

/** 拦截验证码响应：DEBUG=true 时回显明文 debugCode（UI 走查专用通道） */
let debugCode = '';
page.on('response', async (res) => {
    if (res.url().includes('/api/auth/captcha') && res.status() === 200) {
        try {
            const j = await res.json();
            if (j.data && j.data.debugCode) debugCode = j.data.debugCode;
        } catch { /* 响应体非 JSON 时忽略 */ }
    }
});

/**
 * 带登录态的 API 调用（关注/取关断言走接口，UI 只验按钮态）
 * @param {string} path
 * @param {Object} [options]
 * @returns {Promise<{status: number, body: Object}>}
 */
async function api(path, options = {}) {
    const token = await page.evaluate(() => localStorage.getItem('fk_token'));
    assert(token, '登录态缺失');
    const res = await fetch(`${BASE}/api${path}`, {
        ...options,
        headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            ...(options.headers || {}),
        },
    });
    let body = null;
    try { body = await res.json(); } catch { /* 空响应体 */ }
    return { status: res.status, body };
}

console.log('=== r95 T-14 关注关系走查（chromium 1280x800） ===');

console.log('[分组] 验证码登录');
await case_w('W95-1', '登录页 debugCode 填入 + zhangwl 登录成功', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.captcha-img', { timeout: 8000 });
    for (let i = 0; i < 20 && !debugCode; i++) await page.waitForTimeout(100);
    assert(debugCode.length > 0, '未拦截到 /api/auth/captcha 的 debugCode（后端需 DEBUG=true）');
    await page.fill('input[placeholder="用户名"]', SEED_USER);
    await page.fill('input[placeholder="密码"]', SEED_PWD);
    await page.fill('input[placeholder="验证码"]', debugCode);
    await page.press('input[placeholder="验证码"]', 'Enter');
    await page.waitForFunction(() => !!localStorage.getItem('fk_token'), undefined, { timeout: 8000 });
});

console.log('[分组] 关注 / 取关链路');
await case_w('W95-2', '关注目标用户：POST 200 + 按钮变「已关注」', async () => {
    // 幂等复位：已关注则先取关
    const st0 = await api(`/users/${TARGET_ID}/follow-status`);
    if (st0.body && st0.body.data && st0.body.data.followed) {
        await api(`/users/${TARGET_ID}/follow`, { method: 'DELETE' });
    }
    await page.goto(`${BASE}/user/${TARGET_ID}`, { waitUntil: 'networkidle', timeout: 30000 });
    const btn = page.locator('.op-btn.follow').first();
    await btn.waitFor({ timeout: 8000 });
    const resPromise = page.waitForResponse(
        (r) => new RegExp(`/api/users/${TARGET_ID}/follow$`).test(r.url()) && r.request().method() === 'POST',
        { timeout: 6000 },
    );
    await btn.click();
    const res = await resPromise;
    assert(res.status() === 200, `关注接口 HTTP ${res.status()}`);
    await page.waitForFunction(
        () => (document.querySelector('.op-btn.follow') || { className: '' }).className.includes('on'),
        undefined, { timeout: 6000 },
    );
    const text = await btn.textContent();
    assert(text.includes('已关注'), `按钮文案=${text}`);
    const st = await api(`/users/${TARGET_ID}/follow-status`);
    assert(st.body.data.followed === true, '服务端关注态未写入');
});

await case_w('W95-3', '重复关注幂等：already=true，刷新后仍为已关注', async () => {
    const again = await api(`/users/${TARGET_ID}/follow`, { method: 'POST' });
    assert(again.status === 200, `重复关注 HTTP ${again.status}`);
    assert(again.body.data.already === true, `already=${again.body.data.already}（期望 true）`);
    assert(again.body.data.followed === true, '重复关注后 followed 应为 true');
    await page.reload({ waitUntil: 'networkidle' });
    const btn = page.locator('.op-btn.follow').first();
    await btn.waitFor({ timeout: 8000 });
    assert((await btn.getAttribute('class')).includes('on'), '刷新后关注态丢失');
});

await case_w('W95-4', '取关：DELETE 200 + 按钮回到「+ 关注」', async () => {
    const btn = page.locator('.op-btn.follow').first();
    const resPromise = page.waitForResponse(
        (r) => new RegExp(`/api/users/${TARGET_ID}/follow$`).test(r.url()) && r.request().method() === 'DELETE',
        { timeout: 6000 },
    );
    await btn.click();
    const res = await resPromise;
    assert(res.status() === 200, `取关接口 HTTP ${res.status()}`);
    await page.waitForFunction(
        () => !(document.querySelector('.op-btn.follow') || { className: 'on' }).className.includes('on'),
        undefined, { timeout: 6000 },
    );
    const text = await btn.textContent();
    assert(text.includes('关注') && !text.includes('已关注'), `按钮文案=${text}`);
});

await case_w('W95-5', '未关注再取关返回 404（幂等边界）', async () => {
    const res = await api(`/users/${TARGET_ID}/follow`, { method: 'DELETE' });
    assert(res.status === 404, `再次取关 HTTP ${res.status}（期望 404）`);
    assert(res.body && (res.body.code === 404 || res.body.message), '404 响应体缺失');
});

await case_w('W95-6', '再次关注复活：followed=true 且按钮重新点亮', async () => {
    const res = await api(`/users/${TARGET_ID}/follow`, { method: 'POST' });
    assert(res.status === 200, `复活关注 HTTP ${res.status}`);
    assert(res.body.data.followed === true, '复活后 followed 应为 true');
    const st = await api(`/users/${TARGET_ID}/follow-status`);
    assert(st.body.data.followed === true, '复活后服务端关注态未生效');
    await page.reload({ waitUntil: 'networkidle' });
    const btn = page.locator('.op-btn.follow').first();
    await btn.waitFor({ timeout: 8000 });
    assert((await btn.getAttribute('class')).includes('on'), '复活后按钮未点亮');
    await page.screenshot({ path: `${OUT}\\w95-follow.png` });
});

await browser.close();

// 汇总
console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
console.log(`截图目录: ${OUT}`);
fs.writeFileSync(`${OUT}\\walkthrough-r95-result.json`, JSON.stringify(results, null, 2));
if (fail > 0) process.exit(1);
