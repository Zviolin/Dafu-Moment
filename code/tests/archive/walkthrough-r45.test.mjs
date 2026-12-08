/**
 * r45 走查：AI 供应商注册表（后台可维护）+ 模型设置改版（模型不自动填 / 协议 chip / 官方文档链接）
 * 运行：node tests/walkthrough-r45.test.mjs
 * 前置：docker compose up -d --build backend frontend（前端 8095 / 后端 3000）
 *
 * 用例：
 * - A1 注册表自愈：GET /api/ai/providers 返回 7 项默认（boot 幂等种子）
 * - A2 注册表驱动协议：后台新增自定义供应商（anthropic → mock）→ 用户保存该 key → ask 走 /messages
 * - A3 注册表白名单：未知 provider 保存被拒（422）
 * - U1 模型设置弹窗：下拉 7 项、选 Anthropic 自动填接口地址、模型保持空、协议 chip、文档链接 href 正确
 * - U2 后台 /admin/ai-providers：表格 7 行、编辑弹窗打开、取消无副作用
 * - 收尾：删除 A2 新增供应商、恢复 zhangwl 原 AI 配置（幂等）
 */
import { chromium_exe } from './_playwright-exe.mjs';
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';

const BASE = 'http://localhost:8095';
const API = 'http://localhost:3000';
const EXE = chromium_exe();
const OUT = 'C:\\Users\\Zviolin\\AppData\\Local\\Temp\\lb-e2e';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let pass = 0, fail = 0;

/**
 * 登记一个走查用例
 * @param {string} id - R-xx
 * @param {string} desc
 * @param {Function} fn
 */
async function case_r(id, desc, fn) {
    try {
        await fn();
        pass++;
        results.push({ id, desc, ok: true });
        console.log(`  [PASS] ${id} ${desc}`);
    } catch (e) {
        fail++;
        results.push({ id, desc, ok: false, msg: String(e.message || e).slice(0, 300) });
        console.log(`  [FAIL] ${id} ${desc} -> ${String(e.message || e).slice(0, 300)}`);
    }
}

/** 断言 */
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

/* ---------------- 本地 mock Anthropic 端点 ---------------- */
const hits = [];
const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        if (req.url.endsWith('/messages')) {
            hits.push({ ver: req.headers['anthropic-version'], xapikey: req.headers['x-api-key'] });
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ content: [{ type: 'text', text: '【MOCK-ANTHROPIC-R45】注册表驱动协议连通。' }] }));
        } else { res.statusCode = 404; res.end('{}'); }
    });
});
await new Promise((r) => mock.listen(17522, r));
const MOCK_BASE = 'http://host.docker.internal:17522/v1';
console.log('  mock Anthropic 端点已启动 :17522');

/* ---------------- 登录（管理员 + 普通用户） ---------------- */
/**
 * API 登录（DEBUG 验证码通道）
 * @param {string} username
 * @param {string} password
 */
async function login_api(username, password) {
    const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
    const r = await (await fetch(`${BASE}/api/auth/login`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password, captchaId: cap.data.captchaId, captchaCode: cap.data.debugCode }),
    })).json();
    assert(r.data && r.data.token, `${username} 登录失败: ${JSON.stringify(r).slice(0, 100)}`);
    return { H: { authorization: `Bearer ${r.data.token}`, 'content-type': 'application/json' }, token: r.data.token, user: r.data.user };
}
const admin = await login_api('admin', (process.env.DAFU_ADMIN_PASSWORD || 'admin123'));
const user = await login_api('zhangwl', '123456');

/* 幂等：记录 zhangwl 原配置 */
const orig_cfg = await (await fetch(`${API}/api/me/ai-config`, { headers: user.H })).json();
const orig = { provider: orig_cfg.data?.provider || 'openai', baseUrl: orig_cfg.data?.baseUrl || '', model: orig_cfg.data?.model || '' };

console.log('=== r45 走查（AI 供应商注册表 + 模型设置改版） ===');

/* r94 迁移：供应商注册表已收敛为「10 家国内供应商」，移除了 anthropic / openai_official 两个国外预设；
 * 模型配置接口从 PUT /me/ai-config 升级为多模型 CRUD /api/ai/models；
 * 前端「供应商下拉」改为「供应商网格」，协议小签 .proto-chip 并入表单「接口类型」选择器。
 * 断言背后的产品能力不变：注册表自愈、注册表驱动的协议选择、白名单拦截、后台可视管理。
 */
await case_r('A1', '注册表自愈：GET /api/ai/providers 返回 10 项国内供应商（协议/端点/双文档链接齐全）', async () => {
    const r = await (await fetch(`${API}/api/ai/providers`, { headers: user.H })).json();
    assert(r.code === 0 && Array.isArray(r.data), `列表异常: ${JSON.stringify(r).slice(0, 120)}`);
    assert(r.data.length === 10, `应 10 项供应商: ${r.data.length}`);
    const keys = r.data.map((p) => p.providerKey);
    for (const k of ['openai', 'deepseek', 'qwen', 'kimi', 'zhipu', 'doubao', 'minimax', 'hunyuan', 'siliconflow']) {
        assert(keys.includes(k), `缺供应商 ${k}: ${keys}`);
    }
    // 国外预设已移除
    assert(!keys.includes('anthropic') && !keys.includes('openai_official'),
        `不应再有国外预设: ${keys}`);
    // 「自定义」必须置顶（openai key 复用为自定义项）
    assert(r.data[0].providerKey === 'openai' && r.data[0].name === '自定义',
        `首项应为「自定义」: ${JSON.stringify(r.data[0]).slice(0, 120)}`);
    const ds = r.data.find((p) => p.providerKey === 'deepseek');
    assert(ds.protocol === 'openai' && ds.baseUrl.includes('deepseek'), `deepseek 项异常: ${JSON.stringify(ds)}`);
    // 所有项协议只能是 openai / anthropic
    for (const p of r.data) assert(['openai', 'anthropic'].includes(p.protocol), `协议越界: ${p.providerKey}=${p.protocol}`);
});

await case_r('A2', '注册表驱动协议：后台新增自定义 anthropic 供应商 → 新增模型 → ask 走 /messages 命中 mock', async () => {
    // 幂等前置：清理上轮可能残留的 mock_lab
    const pre = await (await fetch(`${API}/api/admin/ai-providers`, { headers: admin.H })).json();
    const stale = (pre.data || []).find((p) => p.providerKey === 'mock_lab');
    if (stale) await fetch(`${API}/api/admin/ai-providers/${stale.id}`, { method: 'DELETE', headers: admin.H });
    // 后台新增自定义供应商（协议 anthropic，端点指向 mock）
    const cr = await (await fetch(`${API}/api/admin/ai-providers`, {
        method: 'POST', headers: admin.H,
        body: JSON.stringify({ providerKey: 'mock_lab', name: '实验室 Claude', protocol: 'anthropic', baseUrl: MOCK_BASE, consoleUrl: 'https://example.com/console', modelDocUrl: 'https://example.com/models', enabled: 1, sortOrder: 50 }),
    })).json();
    assert(cr.code === 0, `新增供应商失败: ${JSON.stringify(cr).slice(0, 120)}`);
    // 用户新增一个模型，走该供应商（r94：POST /api/ai/models）
    const sv = await (await fetch(`${API}/api/ai/models`, {
        method: 'POST', headers: user.H,
        body: JSON.stringify({ provider: 'mock_lab', protocol: 'anthropic', baseUrl: MOCK_BASE, modelId: 'mock-lab-model', displayName: '', apiKey: 'sk-lab-mock-key-0001' }),
    })).json();
    assert(sv.code === 0, `新增模型失败: ${JSON.stringify(sv).slice(0, 140)}`);
    // 已有使用中配置时新增不抢占 → 显式切到该模型
    const lst = await (await fetch(`${API}/api/ai/models`, { headers: user.H })).json();
    if (lst.data?.selectedId !== sv.data.id) {
        const selr = await fetch(`${API}/api/ai/models/${sv.data.id}/select`, { method: 'PUT', headers: user.H });
        assert(selr.status === 200, `切换模型失败: ${selr.status}`);
    }
    // 提问 → mock /messages 命中
    const ask = await (await fetch(`${API}/api/ai/ask`, { method: 'POST', headers: user.H, body: JSON.stringify({ question: '推荐一个好吃的' }) })).json();
    assert(ask.code === 0 && ask.data.degraded === false, `ask 异常: ${JSON.stringify(ask).slice(0, 140)}`);
    assert(String(ask.data.answer).includes('MOCK-ANTHROPIC-R45'), `回答未命中 mock: ${String(ask.data.answer).slice(0, 80)}`);
    assert(hits.length > 0 && hits[hits.length - 1].ver === '2023-06-01', 'anthropic-version 头缺失');
});

await case_r('A3', '注册表白名单：未知 provider 保存被拒（HTTP 422）', async () => {
    const resp = await fetch(`${API}/api/ai/models`, {
        method: 'POST', headers: user.H,
        body: JSON.stringify({ provider: 'ghost_provider', protocol: 'openai', baseUrl: 'https://x.com/v1', modelId: 'm', apiKey: 'k' }),
    });
    const r = await resp.json();
    assert(resp.status === 422, `未知供应商应 HTTP 422: ${resp.status} ${JSON.stringify(r).slice(0, 120)}`);
    assert(String(r.msg).includes('未知供应商'), `错误文案异常: ${r.msg}`);
});

/* ---- UI 层 ---- */
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [user.token, user.user]);

await page.goto(`${BASE}/ai`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.chat-head', { timeout: 15000 });

await case_r('U1', '模型设置弹窗：供应商网格 10+1 项、选自定义供应商自动填接口地址、模型保持空、协议随供应商、文档链接正确', async () => {
    await page.click('.chat-head .head-btn[aria-label="模型设置"]');
    const dlg = page.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    // r94：下拉 → 供应商网格（10 默认 + 1 A2 新增 = 11）
    // 注意：A2 已建过模型，弹窗打开是「列表态」，必须先点「＋ 添加模型」才进网格
    const add_btn = dlg.locator('.add-model-btn');
    await add_btn.waitFor({ state: 'visible', timeout: 8000 });
    await add_btn.click();
    await dlg.locator('.prov-item').first().waitFor({ state: 'visible', timeout: 8000 });
    const names = await dlg.locator('.prov-item').allInnerTexts();
    assert(names.length === 11, `网格应 11 项（10 默认+1 自定义）: ${names.length} -> ${names.join('/')}`);
    // 选 A2 新增的「实验室 Claude」：协议 anthropic、端点由注册表带出
    await dlg.locator('.prov-item:has-text("实验室 Claude")').click();
    await dlg.locator('.el-form').waitFor({ state: 'visible', timeout: 5000 });
    const inputs = dlg.locator('.el-form-item .el-input__inner');
    const baseVal = await inputs.nth(0).inputValue();
    const modelVal = await inputs.nth(1).inputValue();
    assert(baseVal.includes('17522'), `接口地址未随供应商带出: ${baseVal}`);
    assert(modelVal === '', `模型 ID 不应自动填写，实际: ${modelVal}`);
    // r94：.proto-chip 已移除，协议改由「接口类型」选择器回显
    assert((await dlg.locator('.provider-select').innerText()).includes('Anthropic'),
        '接口类型未随供应商协议回显为 Anthropic');
    // 文档链接（A2 新增供应商配的 modelDocUrl 与 consoleUrl）
    const hrefs = await dlg.locator('.doc-link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    assert(hrefs.some((h) => h && h.includes('example.com')), `文档链接未随供应商: ${hrefs}`);
    assert(await dlg.locator('.doc-link:has-text("模型接入文档")').count() === 1, '模型接入文档链接缺失');
    await page.screenshot({ path: `${OUT}\\r45-dialog-provider.png` });
    await page.locator('.el-dialog:visible .el-dialog__headerbtn').click();
    await page.waitForTimeout(400);
});

await case_r('U2', '后台 AI 供应商管理页：表格含默认+自定义、编辑弹窗可开、标识禁改', async () => {
    // 管理页需管理员身份：另开 admin 上下文（前台走查上下文是 zhangwl，会被 admin 守卫拦截）
    const actx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const apage = await actx.newPage();
    await apage.addInitScript(([t, u]) => {
        localStorage.setItem('fk_token', t);
        localStorage.setItem('fk_user', JSON.stringify(u));
    }, [admin.token, admin.user]);
    await apage.goto(`${BASE}/admin/ai-providers`, { waitUntil: 'domcontentloaded' });
    // r94：页面根类名 .prov-mgr → .ai（ai-providers-view.vue）
    await apage.waitForSelector('.ai .el-table__row', { timeout: 15000 });
    const rows = await apage.locator('.ai .el-table__row').count();
    assert(rows === 11, `表格应 11 行（10 默认+1 自定义）: ${rows}`);
    // 编辑弹窗：打开 → 修改标识 → 保存 → 库里标识不变（证明标识真实不可改）
    await apage.locator('.ai .el-table__row:has-text("实验室 Claude") button:has-text("编辑")').first().click();
    const dlg = apage.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    /* r94 迁移：原断言读前端 `.isDisabled()`（旧实现给标识输入框加了 disabled）。
     * 现在前端不再禁用该输入框，但后端 admin_save_provider 的 UPDATE 语料**根本不含 provider_key**
     * （只做唯一性校验）→ 标识实际不可改。
     * 因此改为验证真实行为：改一个标识再保存，库里应仍是原标识。
     * 这比读前端属性更强 —— 前端能改但后端忽略，等于「改了不生效」，用户体感一致却不该被断言为「可改」。
     */
    const keyInput = dlg.locator('.el-form-item:has-text("标识") .el-input__inner');
    const original_key = await keyInput.inputValue();
    assert(original_key === 'mock_lab', `编辑前标识应为 mock_lab，实际 ${original_key}`);
    await keyInput.fill('mock_lab_renamed');
    await dlg.locator('.el-dialog__footer button:has-text("保存")').click();
    await apage.waitForTimeout(900);
    const after = await (await fetch(`${API}/api/admin/ai-providers`, { headers: admin.H })).json();
    const renamed = (after.data || []).find((p) => p.providerKey === 'mock_lab_renamed');
    const kept = (after.data || []).find((p) => p.providerKey === 'mock_lab');
    assert(!renamed && !!kept, `标识应不可改（改后库内仍应为 mock_lab），实际 renamed=${!!renamed} kept=${!!kept}`);
    await apage.screenshot({ path: `${OUT}\\r45-admin-providers.png` });
    await actx.close();
});

/* ---- 收尾：删除自定义供应商 + 清空走查模型 ---- */
try {
    const lst = await (await fetch(`${API}/api/admin/ai-providers`, { headers: admin.H })).json();
    const lab = (lst.data || []).find((p) => p.providerKey === 'mock_lab');
    if (lab) await fetch(`${API}/api/admin/ai-providers/${lab.id}`, { method: 'DELETE', headers: admin.H });
    // r94：模型配置按多模型口径清理
    const ms = await (await fetch(`${API}/api/ai/models`, { headers: user.H })).json();
    for (const m of ms.data?.list || []) {
        if (m.platformId) continue;
        await fetch(`${API}/api/ai/models/${m.id}`, { method: 'DELETE', headers: user.H });
    }
    console.log('  已删除自定义供应商并清空走查模型');
} catch { /* 收尾失败不影响走查结论 */ }

await browser.close();
mock.close();
console.log(`\n=== 结果：${pass} 通过 / ${fail} 失败 ===`);
process.exit(fail ? 1 : 0);
