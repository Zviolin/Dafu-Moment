/**
 * r44 走查：AI 多供应商接入（参考 Trae 自定义端点）+ 知识库增强 + 推荐卡地图跳转
 * 运行：node tests/walkthrough-r44.test.mjs
 * 前置：docker compose up -d --build backend frontend（前端 8095 / 后端 3000）
 *
 * 验证口径（r94 迁移后）：
 * - A1 OpenAI 兼容协议：自配模型指向本地 mock 端点 → ask 走 /chat/completions，回答带 MOCK 标记、不降级
 * - A2 Anthropic 原生协议：protocol=anthropic → ask 走 /messages（x-api-key + anthropic-version 头、
 *   system 独立字段、messages 首条为 user），回答带 MOCK-ANTHROPIC 标记
 * - A3 供应商白名单：未注册的 provider 保存被拒（422，不再「静默回落 openai」）
 * - U1-U3 UI：供应商网格（注册表 10 家、自定义置顶）→ 点某家自动带出端点 → 保存走 POST /api/ai/models
 * - U4 推荐卡「地图」钮 → /map?focus=id 直达弹食区详情卡
 *
 * 走查结束清空本账号的走查模型（幂等）
 *
 * r94 迁移说明：模型配置接口已从「单配置 PUT /api/me/ai-config」升级为「多模型 CRUD
 *   /api/ai/models」（GET 列表 / POST 新增 / PUT :id / DELETE :id / PUT :id/select），
 *   供应商也从「表单内下拉 7 项预设」改为「供应商网格（注册表驱动）」。
 *   本次把 A 系列接口调用与 U1~U3 的 UI 动线全部迁到新口径，
 *   断言背后的产品能力（双协议真实打通、白名单拦截、UI 自动带出端点、保存落库）保持不变。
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

/* ---------------- 本地 mock LLM 服务器（双协议） ---------------- */
const hits = { openai: [], anthropic: [] };
const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        try {
            const parsed = body ? JSON.parse(body) : {};
            if (req.url.includes('/chat/completions')) {
                hits.openai.push({ auth: req.headers.authorization, model: parsed.model, msgs: (parsed.messages || []).length });
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify({ choices: [{ message: { content: '【MOCK-OPENAI】福宝已连通：OpenAI 兼容协议正常，推荐见下方卡片。' } }] }));
            } else if (req.url.endsWith('/messages')) {
                hits.anthropic.push({
                    xapikey: req.headers['x-api-key'], ver: req.headers['anthropic-version'],
                    hasSystem: !!parsed.system, firstRole: parsed.messages && parsed.messages[0] ? parsed.messages[0].role : null,
                    model: parsed.model, maxTokens: parsed.max_tokens,
                });
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify({ content: [{ type: 'text', text: '【MOCK-ANTHROPIC】福宝已连通：Claude 原生 /messages 协议正常，推荐见下方卡片。' }] }));
            } else {
                res.statusCode = 404; res.end('{}');
            }
        } catch (e) {
            res.statusCode = 500; res.end(JSON.stringify({ err: String(e) }));
        }
    });
});
await new Promise((r) => mock.listen(17521, r));
console.log('  mock LLM 服务器已启动 :17521（openai /v1/chat/completions + anthropic /v1/messages）');
const MOCK_BASE = 'http://host.docker.internal:17521/v1'; // 容器内 backend 访问宿主机

/* ---------------- 登录 ---------------- */
const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
const login = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'zhangwl', password: '123456', captchaId: cap.data.captchaId, captchaCode: cap.data.debugCode }),
})).json();
assert(login.data && login.data.token, `API 登录失败: ${JSON.stringify(login).slice(0, 120)}`);
const H = { authorization: `Bearer ${login.data.token}`, 'content-type': 'application/json' };

/* ---------------- 模型配置辅助（多模型 CRUD 口径） ---------------- */

/**
 * 拉取当前账号的模型列表
 * @returns {Promise<{list:Array, selectedId:number|null}>}
 */
async function list_models() {
    const r = await (await fetch(`${API}/api/ai/models`, { headers: H })).json();
    assert(r.code === 0, `拉取模型列表失败: ${JSON.stringify(r).slice(0, 120)}`);
    return r.data || { list: [], selectedId: null };
}

/**
 * 新增一个模型配置
 * @param {Object} body - { provider, protocol, baseUrl, modelId, displayName, apiKey }
 * @returns {Promise<Object>}
 */
async function add_model(body) {
    const r = await (await fetch(`${API}/api/ai/models`, { method: 'POST', headers: H, body: JSON.stringify(body) })).json();
    assert(r.code === 0, `新增模型失败: ${JSON.stringify(r).slice(0, 160)}`);
    return r.data;
}

/**
 * 切换使用中的模型
 * @param {number} id
 */
async function select_model(id) {
    const r = await fetch(`${API}/api/ai/models/${id}/select`, { method: 'PUT', headers: H });
    assert(r.status === 200, `切换模型失败: ${r.status}`);
}

/**
 * 提问（简化封装）
 * @param {string} q
 */
async function ask_api(q) {
    const r = await (await fetch(`${API}/api/ai/ask`, { method: 'POST', headers: H, body: JSON.stringify({ question: q }) })).json();
    assert(r.code === 0, `ask 失败: ${JSON.stringify(r).slice(0, 120)}`);
    return r.data;
}

/** 清空本账号的全部自配模型（走查幂等基线） */
async function clear_models() {
    const { list } = await list_models();
    for (const m of list || []) {
        // 平台引用行不能按自配删除，跳过（platformId 非空）
        if (m.platformId) continue;
        await fetch(`${API}/api/ai/models/${m.id}`, { method: 'DELETE', headers: H });
    }
}

// 基线：先记录原状态（便于人看），再清空，保证每个用例从确定状态出发
const before = await list_models();
console.log(`  原模型数：${(before.list || []).length}，使用中：${before.selectedId ?? '(无)'}`);
await clear_models();

console.log('=== r44 走查（AI 多供应商 + 知识库 + 地图跳转） ===');

/* ---- API 层：双协议确定性验证 ---- */

await case_r('A1', 'OpenAI 兼容协议：自配 mock 端点 → /chat/completions 命中、不降级、rec 带 canteenId', async () => {
    await add_model({ provider: 'openai', protocol: 'openai', baseUrl: MOCK_BASE, modelId: 'mock-chat-model', displayName: '', apiKey: 'sk-mock-key-1234567890' });
    const data = await ask_api('推荐一个好吃的菜');
    assert(data.degraded === false, `不应降级: degraded=${data.degraded} answer=${String(data.answer).slice(0, 80)}`);
    assert(String(data.answer).includes('MOCK-OPENAI'), `回答未命中 mock: ${String(data.answer).slice(0, 80)}`);
    assert(hits.openai.length > 0 && hits.openai[hits.openai.length - 1].auth === 'Bearer sk-mock-key-1234567890', 'Authorization 头未带 Bearer key');
    assert(hits.openai[hits.openai.length - 1].model === 'mock-chat-model', 'model 未透传');
    assert(Array.isArray(data.recommendations) && data.recommendations.length > 0, '推荐卡为空');
    for (const r of data.recommendations) assert(r.canteenId > 0, `推荐卡缺 canteenId: ${JSON.stringify(r).slice(0, 100)}`);
});

await case_r('A2', 'Anthropic 原生协议：/messages 命中（x-api-key + 版本头 + system 独立 + user 首条）', async () => {
    // r94：供应商与协议已解耦 —— 用已注册的 deepseek 供应商 + protocol=anthropic 表达「原生 Messages 协议」
    const m = await add_model({ provider: 'deepseek', protocol: 'anthropic', baseUrl: MOCK_BASE, modelId: 'mock-claude-model', displayName: '', apiKey: 'sk-ant-mock-key-1234' });
    // 已有使用中配置时新增不抢占，需显式切换
    const cur = await list_models();
    if (cur.selectedId !== m.id) await select_model(m.id);
    const data = await ask_api('有什么不辣的推荐');
    assert(data.degraded === false, `不应降级: degraded=${data.degraded}`);
    assert(String(data.answer).includes('MOCK-ANTHROPIC'), `回答未命中 mock: ${String(data.answer).slice(0, 80)}`);
    const h = hits.anthropic[hits.anthropic.length - 1];
    assert(h && h.xapikey === 'sk-ant-mock-key-1234', 'x-api-key 头缺失/不符');
    assert(h.ver === '2023-06-01', `anthropic-version 头异常: ${h.ver}`);
    assert(h.hasSystem === true, 'system 未独立成字段');
    assert(h.firstRole === 'user', `messages 首条应为 user: ${h.firstRole}`);
    assert(h.model === 'mock-claude-model' && h.maxTokens === 600, 'model/max_tokens 未透传');
});

await case_r('A3', '供应商白名单：未注册 provider 保存被拒（HTTP 422）', async () => {
    // r94：旧口径是「非法 provider 静默回落 openai」，现改为显式拒绝（r45/r46 同口径）
    const resp = await fetch(`${API}/api/ai/models`, {
        method: 'POST', headers: H,
        body: JSON.stringify({ provider: 'not-a-provider', protocol: 'openai', baseUrl: MOCK_BASE, modelId: 'm', apiKey: 'k' }),
    });
    assert(resp.status === 422, `未注册供应商应 422，实际 ${resp.status}`);
    const body = await resp.json();
    assert(String(body.code) !== '0', `不应保存成功: ${JSON.stringify(body).slice(0, 120)}`);
});

/* ---- UI 层 ---- */
await clear_models();   // 回到「无模型」基线：弹窗打开即进供应商网格态

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [login.data.token, login.data.user]);

await page.goto(`${BASE}/ai`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.chat-head', { timeout: 15000 });

await case_r('U1', '供应商网格：注册表 10 家国内供应商、自定义置顶、无国外预设', async () => {
    await page.click('.chat-head .head-btn[aria-label="模型设置"]');
    const dlg = page.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    // 无模型时直接进供应商网格态
    await dlg.locator('.prov-item').first().waitFor({ state: 'visible', timeout: 8000 });
    const names = await dlg.locator('.prov-item').allInnerTexts();
    assert(names.length === 10, `供应商应 10 家: ${names.length} -> ${names.join('/')}`);
    assert(names[0].includes('自定义'), `首项应为「自定义」: ${names[0]}`);
    assert(names.join().includes('DeepSeek') && names.join().includes('智谱') && names.join().includes('通义千问'),
        `国内供应商缺失: ${names.join('/')}`);
    assert(!names.join().includes('Anthropic') && !names.join().includes('OpenAI 官方'),
        `不应再出现国外预设: ${names.join('/')}`);
    await page.screenshot({ path: `${OUT}\\r44-provider-grid.png` });
});

await case_r('U2', '选 DeepSeek：自动填官方端点、模型 ID 保持空、接口类型可切 Anthropic', async () => {
    const dlg = page.locator('.el-dialog:visible');
    await dlg.locator('.prov-item:has-text("DeepSeek")').click();
    await dlg.locator('.el-form').waitFor({ state: 'visible', timeout: 5000 });
    // 表单输入依次为：接口地址(0) / 模型 ID(1) / 展示名称(2) / API Key(3)
    const inputs = dlg.locator('.el-form-item .el-input__inner');
    const baseVal = await inputs.nth(0).inputValue();
    const modelVal = await inputs.nth(1).inputValue();
    assert(baseVal.includes('deepseek'), `端点未自动填: ${baseVal}`);
    assert(modelVal === '', `模型 ID 应保持空: ${modelVal}`);
    // 供应商固定展示 + 协议可改
    assert((await dlg.locator('.prov-fixed').innerText()).includes('DeepSeek'), '供应商未固定展示');
    await dlg.locator('.provider-select').click();
    await page.locator('.el-select-dropdown:visible .el-select-dropdown__item:has-text("Anthropic")').click();
    await page.waitForTimeout(300);
    assert((await dlg.locator('.provider-select').innerText()).includes('Anthropic'), '接口类型未切到 Anthropic');
    const hrefs = await dlg.locator('.doc-link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    assert(hrefs.some((h) => h && h.includes('deepseek')), `文档链接应随供应商: ${hrefs}`);
    await page.screenshot({ path: `${OUT}\\r44-provider-form.png` });
});

await case_r('U3', '保存模型：POST /api/ai/models 成功且列表回显该行', async () => {
    const dlg = page.locator('.el-dialog:visible');
    const inputs = dlg.locator('.el-form-item .el-input__inner');
    const uniq = `r44-ui-${Date.now().toString(36)}`;
    await inputs.nth(1).fill(uniq);                       // 模型 ID
    await inputs.nth(3).fill('sk-ant-ui-test-key-0001');  // API Key
    const [resp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/ai/models') && r.request().method() === 'POST', { timeout: 10000 }),
        dlg.locator('.cfg-ops button:has-text("添加模型")').click(),
    ]);
    const body = await resp.json();
    assert(resp.status() === 200 && body.code === 0, `保存失败: ${JSON.stringify(body).slice(0, 160)}`);
    // 保存后回列表态，新行出现
    await dlg.locator('.model-item').first().waitFor({ state: 'visible', timeout: 8000 });
    const rows = await dlg.locator('.model-item').count();
    assert(rows >= 1, `保存后列表应有该行，实际 ${rows}`);
    // 密钥掩码回显（不出现明文）
    const list_text = await dlg.locator('.model-list').innerText();
    assert(!list_text.includes('sk-ant-ui-test-key-0001'), '列表不应回显明文密钥');
    // 关闭弹窗
    await page.locator('.el-dialog:visible .el-dialog__headerbtn').click();
    await page.waitForTimeout(400);
});

await case_r('U4', 'AI 提问端到端：回答+推荐卡渲染，「地图」钮跳 /map?focus= 弹食区详情卡', async () => {
    // 重建一个指向 mock 的 openai 模型（U3 存的是 anthropic 协议，走不通 mock 的 openai 分支）
    await clear_models();
    await add_model({ provider: 'openai', protocol: 'openai', baseUrl: MOCK_BASE, modelId: 'mock-chat-model', displayName: '', apiKey: 'sk-mock-key-1234567890' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.chat-head', { timeout: 15000 });

    // r94：输入区已是 textarea，发送钮是圆形 icon 按钮 .send-btn
    await page.fill('.input-bar textarea', '推荐一个好吃的');
    await page.click('.input-bar .send-btn');
    await page.locator('.msg.ai .recs .rec-card').first().waitFor({ state: 'visible', timeout: 25000 });
    // r94：地图按钮类名 .rec-map → .rec-ico（图标按钮，带 aria-label）
    const chip = page.locator('.msg.ai .recs .rec-ico').first();
    const chipCount = await page.locator('.msg.ai .recs .rec-ico').count();
    assert(chipCount > 0, '推荐卡无「地图」按钮');
    await page.screenshot({ path: `${OUT}\\r44-rec-map-chip.png` });
    // 点击 → /map?focus=id → 食区详情卡弹出
    await Promise.all([
        page.waitForURL(/\/map\?focus=\d+/, { timeout: 15000 }),
        chip.click(),
    ]);
    await page.locator('.pin-card').waitFor({ state: 'visible', timeout: 20000 });
    const focusId = Number(new URL(page.url()).searchParams.get('focus'));
    const cardName = await page.locator('.pin-card .pc-title').innerText();
    assert(focusId > 0 && cardName.length > 0, `focus 直达异常: url=${page.url()} card=${cardName}`);
    await page.waitForTimeout(2500); // 等瓦片底图出图（SwiftShader 首帧慢，测量噪声规避）
    await page.screenshot({ path: `${OUT}\\r44-map-focus.png` });
});

/* ---- 收尾：清空走查模型（幂等） ---- */
try {
    await clear_models();
    console.log('  已清空走查模型配置');
} catch { /* 恢复失败不影响走查结论 */ }

await browser.close();
mock.close();
console.log(`\n=== 结果：${pass} 通过 / ${fail} 失败 ===`);
process.exit(fail ? 1 : 0);
