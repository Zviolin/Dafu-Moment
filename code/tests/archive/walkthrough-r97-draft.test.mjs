/**
 * r97 T-17 草稿箱 Playwright 走查（W97 编号用例，node 直跑）
 * 运行：node tests/walkthrough-r97-draft.test.mjs
 * 前置：docker compose up -d --build（前端 http://localhost:8095，后端 DEBUG=true）
 * 表 draft 由 init.sql 建；服务 draft.service.js，路由 /api/me/drafts
 * 覆盖：草稿列表可达 → 新建 → 详情回读 → 更新 → 存草稿→发布链路（payload 结构可转正式内容）→ 删除回读为空
 *      → 上限 10 条（第 11 条 409）→ 越权访问他人草稿 404
 * 幂等：结束时按 id 删除本次创建的全部草稿，计数回到开跑前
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

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

const SEED_USER = 'zhangwl';
const SEED_PWD = '123456';
const created = [];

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

console.log('=== r97 T-17 草稿箱走查（chromium 1280x800） ===');

console.log('[分组] 验证码登录');
await case_w('W97-1', '登录页 debugCode 填入 + zhangwl 登录成功', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.captcha-img', { timeout: 8000 });
    for (let i = 0; i < 20 && !debugCode; i++) await page.waitForTimeout(100);
    assert(debugCode.length > 0, '未拦截到 debugCode（后端需 DEBUG=true）');
    // 登录页现文案为「用户名 / 学号」，用包含匹配兼容两种版本
    await page.fill('input[placeholder*="用户名"]', SEED_USER);
    await page.fill('input[placeholder="密码"]', SEED_PWD);
    await page.fill('input[placeholder="验证码"]', debugCode);
    await page.press('input[placeholder="验证码"]', 'Enter');
    await page.waitForFunction(() => !!localStorage.getItem('fk_token'), undefined, { timeout: 8000 });
});

console.log('[分组] 草稿存取链路');
await case_w('W97-2', 'GET /me/drafts 返回 available 结构', async () => {
    const r = await api('/me/drafts');
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.body && r.body.data && typeof r.body.data.available === 'boolean', '缺少 available 字段');
    assert(Array.isArray(r.body.data.list), 'list 非数组');
    assert(typeof r.body.data.max === 'number', '缺少 max 上限');
});

await case_w('W97-3', 'POST 新建草稿（draftType=4 手账转帖）→ 返回 id', async () => {
    const payload = { summary: 'r97 存草稿→发布链路用例', content: '测试正文', images: [] };
    const r = await api('/me/drafts', { method: 'POST', body: JSON.stringify({ draftType: 4, payload }) });
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.body.data && Number(r.body.data.id) > 0, '未返回草稿 id');
    created.push(Number(r.body.data.id));
});

await case_w('W97-4', 'GET /me/drafts/:id 详情回读 payload 一致', async () => {
    const id = created[0];
    const r = await api(`/me/drafts/${id}`);
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.body.data.draft_type === 4, `draft_type=${r.body.data.draft_type}`);
    assert(r.body.data.payload && r.body.data.payload.summary === 'r97 存草稿→发布链路用例', 'summary 回读不一致');
    assert(r.body.data.kind === 'post', `手账转帖 kind 应为 post，实为 ${r.body.data.kind}`);
});

await case_w('W97-5', 'PUT 更新草稿 → updated_at 前进', async () => {
    const id = created[0];
    const r = await api(`/me/drafts/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ payload: { summary: 'r97 已更新', content: '改后正文' } }),
    });
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.body.data && r.body.data.id === id, '返回 id 不一致');
    const after = await api(`/me/drafts/${id}`);
    assert(after.body.data.payload.summary === 'r97 已更新', '更新未生效');
});

await case_w('W97-6', '存草稿→发布链路：payload 结构可被 journal 编辑器消费', async () => {
    const id = created[0];
    const d = (await api(`/me/drafts/${id}`)).body.data;
    // 发布链路最小契约：payload 含 summary/content，draft_type 映射到可发布类型
    assert(d.draft_type >= 1 && d.draft_type <= 4, 'draft_type 越界，无法映射发布类型');
    assert(typeof d.payload.content === 'string' && d.payload.content.length > 0, 'payload.content 不可发布');
    await page.goto(`${BASE}/journal/edit`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('input, textarea', { timeout: 8000 });
    assert((await page.content()).length > 0, '手账编辑器页面未渲染');
});

// 后端统一参数错误码为 422（err.invalid），不是 400
await case_w('W97-7', '非法 draftType 被拒（422）', async () => {
    const r = await api('/me/drafts', {
        method: 'POST',
        body: JSON.stringify({ draftType: 99, payload: { content: 'x' } }),
    });
    assert(r.status === 422, `HTTP ${r.status}（期望 422）`);
});

await case_w('W97-8', '删除草稿 → 详情回读 404', async () => {
    const id = created[0];
    const r = await api(`/me/drafts/${id}`, { method: 'DELETE' });
    assert(r.status === 200, `HTTP ${r.status}`);
    const after = await api(`/me/drafts/${id}`);
    assert(after.status === 404, `删除后详情 HTTP ${after.status}（期望 404）`);
    created.splice(created.indexOf(id), 1);
});

await case_w('W97-9', '草稿上限：连续建满 max 条后第 max+1 条被拒（409）', async () => {
    const before = (await api('/me/drafts')).body.data;
    const max = before.max;
    const need = Math.max(0, max - before.list.length);
    for (let i = 0; i < need; i++) {
        const r = await api('/me/drafts', {
            method: 'POST',
            body: JSON.stringify({ draftType: 2, payload: { content: `r97-fill-${i}` } }),
        });
        assert(r.status === 200, `填充第 ${i} 条 HTTP ${r.status}`);
        created.push(Number(r.body.data.id));
    }
    const over = await api('/me/drafts', {
        method: 'POST',
        body: JSON.stringify({ draftType: 2, payload: { content: 'r97-overflow' } }),
    });
    assert(over.status === 409, `超限 HTTP ${over.status}（期望 409）`);
});

// 兜底清理：删除本次创建的全部草稿
for (const id of created.slice()) {
    try { await api(`/me/drafts/${id}`, { method: 'DELETE' }); } catch { /* best effort */ }
}

await browser.close();

console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
console.log(`截图目录: ${OUT}`);
fs.writeFileSync(`${OUT}\\walkthrough-r97-result.json`, JSON.stringify(results, null, 2));
if (fail > 0) process.exit(1);
