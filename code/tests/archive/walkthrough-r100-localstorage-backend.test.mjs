/**
 * r100 本地业务状态后端化走查（node 直跑）
 * 运行：node tests/walkthrough-r100-localstorage-backend.test.mjs
 * 前置：docker compose up -d --build backend frontend，后端 DEBUG=true
 * 覆盖：关注/取关走 /users/:id/follow，投票状态走 /reviews/:id/vote-status 与 /reviews/:id/vote，
 *      草稿/关注/投票不再写入 localStorage 业务键。
 */
import { chromium_exe } from './_playwright-exe.mjs';
import { chromium } from 'playwright-core';

const BASE = 'http://localhost:8095';
const EXE = chromium_exe();
const TARGET_USER_ID = 3;
const REVIEW_ID = 1;

const results = [];
let pass = 0;
let fail = 0;

function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assert failed');
}

function data_of(r) {
    return r && r.body && r.body.data ? r.body.data : null;
}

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

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();

let debugCode = '';
page.on('response', async (res) => {
    if (res.url().includes('/api/auth/captcha') && res.status() === 200) {
        try {
            const j = await res.json();
            if (j.data && j.data.debugCode) debugCode = j.data.debugCode;
        } catch { /* ignore */ }
    }
});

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

let vote_before = 0;
let up_before = 0;
let down_before = 0;
let follow_before = false;

console.log('=== r100 业务状态后端化走查（chromium 1280x800） ===');

await case_w('W100-1', 'debugCode 登录 zhangwl', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.captcha-img', { timeout: 8000 });
    for (let i = 0; i < 20 && !debugCode; i++) await page.waitForTimeout(100);
    assert(debugCode.length > 0, '未拦截到 debugCode');
    await page.fill('input[placeholder*="用户名"]', 'zhangwl');
    await page.fill('input[placeholder="密码"]', '123456');
    await page.fill('input[placeholder="验证码"]', debugCode);
    await page.press('input[placeholder="验证码"]', 'Enter');
    await page.waitForFunction(() => !!localStorage.getItem('fk_token'), undefined, { timeout: 8000 });
});

await case_w('W100-2', 'GET /me/follows 返回后端真实列表结构', async () => {
    const r = await api('/me/follows');
    assert(r.status === 200, `HTTP ${r.status}`);
    const d = data_of(r);
    assert(d && typeof d.available === 'boolean', '缺少 available');
    assert(Array.isArray(d.following) && Array.isArray(d.followers), '列表字段非数组');
});

await case_w('W100-3', '关注/取关走后端接口并回读状态', async () => {
    const before = data_of(await api(`/users/${TARGET_USER_ID}/follow-status`));
    follow_before = !!(before && before.followed);
    const f = await api(`/users/${TARGET_USER_ID}/follow`, { method: 'POST' });
    assert(f.status === 200, `关注 HTTP ${f.status}`);
    const afterFollow = data_of(await api(`/users/${TARGET_USER_ID}/follow-status`));
    assert(afterFollow && afterFollow.followed === true, '关注后状态未回显');
    const u = await api(`/users/${TARGET_USER_ID}/follow`, { method: 'DELETE' });
    assert(u.status === 200, `取关 HTTP ${u.status}`);
    const afterUnfollow = data_of(await api(`/users/${TARGET_USER_ID}/follow-status`));
    assert(afterUnfollow && afterUnfollow.followed === false, '取关后状态未回显');
});

await case_w('W100-4', 'GET /reviews/:id/vote-status 返回后端投票状态', async () => {
    const r = await api(`/reviews/${REVIEW_ID}/vote-status`);
    assert(r.status === 200, `HTTP ${r.status}`);
    const d = data_of(r);
    assert(d && typeof d.available === 'boolean', '缺少 available');
    assert([1, -1, 0].includes(Number(d.value)), `value 非法：${d.value}`);
    vote_before = Number(d.value) || 0;
});

await case_w('W100-5', '投票 1 → -1 → 0：计数按旧值正确增减', async () => {
    const detail = data_of(await api(`/reviews/${REVIEW_ID}`));
    up_before = Number(detail && detail.upCount) || 0;
    down_before = Number(detail && detail.downCount) || 0;

    const up = data_of(await api(`/reviews/${REVIEW_ID}/vote`, {
        method: 'POST', body: JSON.stringify({ value: 1 }),
    }));
    assert(up && up.value === 1, '投票有用未回写 value=1');
    assert(up.upCount === up_before + (vote_before === 1 ? 0 : 1), '有用计数增量错误');
    assert(up.downCount === down_before - (vote_before === -1 ? 1 : 0), '没用计数未撤销');

    const down = data_of(await api(`/reviews/${REVIEW_ID}/vote`, {
        method: 'POST', body: JSON.stringify({ value: -1 }),
    }));
    assert(down && down.value === -1, '切到没用未回写 value=-1');
    assert(down.upCount === up_before, '切换后有用计数未还原');
    assert(down.downCount === down_before + 1, '切换后没用计数未加一');

    const clear = data_of(await api(`/reviews/${REVIEW_ID}/vote`, {
        method: 'POST', body: JSON.stringify({ value: 0 }),
    }));
    assert(clear && clear.value === 0, '撤销未回写 value=0');
    assert(clear.upCount === up_before, '撤销后有用计数不等于基线');
    assert(clear.downCount === down_before, '撤销后没用计数不等于基线');
});

await case_w('W100-6', '页面操作后无草稿/关注/投票业务 localStorage 键', async () => {
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) =>
        k.startsWith('fk_vote_') || k.startsWith('fk_follow_rel_')
        || k === 'fk_drafts' || k === 'fk_post_draft'));
    assert(keys.length === 0, `仍写入业务键：${keys.join(', ')}`);
});

// 恢复开跑前状态（关注、投票都按后端回写）
try {
    if (follow_before) await api(`/users/${TARGET_USER_ID}/follow`, { method: 'POST' });
    if (vote_before !== 0) {
        await api(`/reviews/${REVIEW_ID}/vote`, {
            method: 'POST', body: JSON.stringify({ value: vote_before }),
        });
    }
} catch { /* 清理失败不覆盖用例结果 */ }

console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
await browser.close();
process.exit(fail ? 1 : 0);
