/**
 * r96 T-18 单层评论 Playwright 走查（W96 编号用例，node 直跑）
 * 运行：node tests/walkthrough-r96-community-comment.test.mjs
 * 前置：docker compose up -d --build（前端 http://localhost:8095，后端 DEBUG=true）
 * 覆盖 AC20：发评论 → 回复二级评论挂到根评论 → 回复的回复仍挂根（不盖楼）→ 列表扁平无层级
 *            → 删除自己评论后 post.comment_count 回落
 * 幂等：只操作最新一条动态，结束时按 id 删除本次创建的评论，计数回到开跑前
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
 * @param {string} id - W96-x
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

/** 种子学生（id=2，密码 123456） */
const SEED_USER = 'zhangwl';
const SEED_PWD = '123456';
/** 本次创建的评论 id，用于兜底清理 */
const created = [];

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
 * 带登录态的 API 调用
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

/**
 * 发评论
 * @param {number} post_id
 * @param {string} content
 * @param {number|null} reply_to
 * @returns {Promise<number>}
 */
async function post_comment(post_id, content, reply_to = null) {
    const payload = { content };
    if (reply_to) payload.replyToCommentId = reply_to;
    const res = await api(`/posts/${post_id}/comments`, { method: 'POST', body: JSON.stringify(payload) });
    assert(res.status === 201, `发评论 HTTP ${res.status} ${JSON.stringify(res.body)}`);
    const id = Number(res.body.data.id);
    assert(Number.isInteger(id) && id > 0, '评论 id 缺失');
    created.push(id);
    return id;
}

/**
 * 读取动态评论数
 * @param {number} post_id
 * @returns {Promise<number>}
 */
async function comment_count(post_id) {
    const res = await api(`/posts/${post_id}`);
    assert(res.status === 200, `读动态 HTTP ${res.status}`);
    return Number(res.body.data.comment_count) || 0;
}

console.log('=== r96 T-18 单层评论走查（chromium 1280x800） ===');

console.log('[分组] 验证码登录');
await case_w('W96-1', '登录页 debugCode 填入 + zhangwl 登录成功', async () => {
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

let POST_ID = 0;
let ROOT_CMT = 0;
let REPLY_CMT = 0;
let REPLY2_CMT = 0;
let COUNT_BEFORE = 0;

await case_w('W96-2', '取最新动态并发表根评论（comment_count +1）', async () => {
    const list = await api('/posts?tab=latest&page=1&size=1');
    assert(list.status === 200, `动态列表 HTTP ${list.status}`);
    const first = list.body.data.list && list.body.data.list[0];
    assert(first && first.id, '最新动态为空，无法走查评论');
    POST_ID = Number(first.id);
    COUNT_BEFORE = await comment_count(POST_ID);
    ROOT_CMT = await post_comment(POST_ID, `r96 根评论 ${Date.now()}`);
    assert(await comment_count(POST_ID) === COUNT_BEFORE + 1, '发表根评论后评论数未 +1');
});

await case_w('W96-3', '回复根评论：二级评论 reply_to_comment_id = 根评论 id', async () => {
    REPLY_CMT = await post_comment(POST_ID, `r96 二级回复 ${Date.now()}`, ROOT_CMT);
    const res = await api(`/posts/${POST_ID}/comments`);
    assert(res.status === 200, `评论列表 HTTP ${res.status}`);
    const row = res.body.data.list.find((c) => Number(c.id) === REPLY_CMT);
    assert(row, '回复未出现在列表');
    assert(Number(row.reply_to_comment_id) === ROOT_CMT, `reply_to_comment_id=${row.reply_to_comment_id}（期望 ${ROOT_CMT}）`);
});

await case_w('W96-4', '回复二级评论：单层化后仍挂到根评论（不盖楼）', async () => {
    REPLY2_CMT = await post_comment(POST_ID, `r96 三级回复 ${Date.now()}`, REPLY_CMT);
    const res = await api(`/posts/${POST_ID}/comments`);
    const row = res.body.data.list.find((c) => Number(c.id) === REPLY2_CMT);
    assert(row, '三级回复未出现在列表');
    assert(Number(row.reply_to_comment_id) === ROOT_CMT, `三级回复挂载=${row.reply_to_comment_id}（期望根 ${ROOT_CMT}）`);
    assert(await comment_count(POST_ID) === COUNT_BEFORE + 3, '三条评论后评论数不为 +3');
});

await case_w('W96-5', '评论列表扁平：无 replies/children 嵌套字段', async () => {
    const res = await api(`/posts/${POST_ID}/comments`);
    const list = res.body.data.list;
    assert(Array.isArray(list), 'list 非数组');
    for (const c of list) {
        assert(!('replies' in c) && !('children' in c) && !('reply_list' in c), `评论 ${c.id} 出现嵌套字段`);
    }
    const mine = list.filter((c) => [ROOT_CMT, REPLY_CMT, REPLY2_CMT].includes(Number(c.id)));
    assert(mine.length === 3, `本次评论在列表中的条数=${mine.length}`);
    await page.goto(`${BASE}/post/p-${POST_ID}`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.cmt-sec', { timeout: 8000 });
    const cardCnt = await page.locator('.cmt-card').count();
    assert(cardCnt >= 3, `评论卡数量=${cardCnt}`);
    await page.screenshot({ path: `${OUT}\\w96-comments.png` });
});

await case_w('W96-6', '删除自己评论：comment_count 逐条回落至开跑前', async () => {
    const ids = [REPLY2_CMT, REPLY_CMT, ROOT_CMT];
    for (let i = 0; i < ids.length; i++) {
        const del = await api(`/comments/${ids[i]}`, { method: 'DELETE' });
        assert(del.status === 200, `删除评论 ${ids[i]} HTTP ${del.status}`);
        const now = await comment_count(POST_ID);
        assert(now === COUNT_BEFORE + (ids.length - i - 1), `删除 ${i + 1} 条后评论数=${now}`);
    }
    assert(await comment_count(POST_ID) === COUNT_BEFORE, '清理后评论数未回到开跑前');
});

// 兜底清理：用例中途失败时把本次创建的评论删掉（已是软删的返回 404，忽略）
for (const id of created.reverse()) {
    try { await api(`/comments/${id}`, { method: 'DELETE' }); } catch { /* 已删除 */ }
}

await browser.close();

// 汇总
console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
console.log(`截图目录: ${OUT}`);
fs.writeFileSync(`${OUT}\\walkthrough-r96-result.json`, JSON.stringify(results, null, 2));
if (fail > 0) process.exit(1);
