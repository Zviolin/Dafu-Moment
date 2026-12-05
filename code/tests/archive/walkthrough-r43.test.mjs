/**
 * r43 走查：AI 模型设置「底部折叠卡 → 头卡小按钮 + 弹窗」（参考主流 AI 页布局）
 * 运行：node tests/walkthrough-r43.test.mjs
 * 前置：docker compose up -d --build frontend（前端 http://localhost:8095）
 *
 * 用例口径：
 * - R1 头卡右侧小按钮渲染（不占版面、旧折叠卡 DOM 零残留）
 * - R2 点开弹窗：标题/三表单字段/状态徽标/保存按钮齐全
 * - R3 保存链路：PUT /api/me/ai-config 成功 + toast（幂等：结束时恢复原值）
 * - R4 关闭重开：掩码/状态回显正常
 * - R5 窄屏 390px 弹窗完整可见（≤520px 弹窗 92% 宽口径）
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
        results.push({ id, desc, ok: false, msg: String(e.message || e).slice(0, 260) });
        console.log(`  [FAIL] ${id} ${desc} -> ${String(e.message || e).slice(0, 260)}`);
    }
}

/** 断言 */
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

/* API 登录拿 token（DEBUG 验证码通道），UI 走查用 localStorage 注入免验证码流程 */
const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
const login = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'zhangwl', password: '123456', captchaId: cap.data.captchaId, captchaCode: cap.data.debugCode }),
})).json();
assert(login.data && login.data.token, `API 登录失败: ${JSON.stringify(login).slice(0, 120)}`);

/* 幂等准备：记录 zhangwl 原 AI 配置，走查结束后恢复 */
const H = { authorization: `Bearer ${login.data.token}` };
const orig_cfg = await (await fetch(`${BASE}/api/me/ai-config`, { headers: H })).json();
const orig = { baseUrl: orig_cfg.data?.baseUrl || '', model: orig_cfg.data?.model || '' };
console.log(`  原配置：baseUrl=${orig.baseUrl || '(空)'} model=${orig.model || '(空)'}`);

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [login.data.token, login.data.user]);

console.log('=== r43 走查（模型设置 按钮+弹窗） ===');

await page.goto(`${BASE}/ai`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.chat-head', { timeout: 15000 });

await case_r('R1', '头卡右侧小按钮：可见 + 语义正确 + 宽度克制 + 旧折叠卡零残留', async () => {
    /* r94 迁移：会话头类名 .ai-head → .chat-head；「模型设置」从带文字按钮收成纯图标按钮
     * （aria-label / title = 模型设置），所以「文本正确」改读 aria-label。
     * 产品诉求不变：①头卡右侧有唯一模型设置入口 ②不占版面（宽度克制）③旧折叠卡零残留。
     */
    const btn = page.locator('.chat-head .head-btn[aria-label="模型设置"]');
    await btn.waitFor({ state: 'visible', timeout: 5000 });
    const aria = (await btn.getAttribute('aria-label')) || '';
    const title = (await btn.getAttribute('title')) || '';
    assert(aria.includes('模型设置') || title.includes('模型设置'),
        `按钮语义异常: aria-label=${aria} title=${title}`);
    const box = await btn.boundingBox();
    assert(box && box.width <= 150, `按钮过宽: ${box?.width}px（应 ≤150）`);
    // 旧折叠卡 DOM 不应再出现
    assert(await page.locator('.cfg-card').count() === 0, '仍有 .cfg-card 残留');
    assert(await page.locator('.cfg-head').count() === 0, '仍有 .cfg-head 残留');
    await page.screenshot({ path: `${OUT}\\r43-ai-head.png` });
});

/* r94 迁移：模型设置弹窗已从「单表单三字段 + 保存设置」重构为「多模型管理」：
 *   列表态（.model-item 可切换/测试/编辑/删除）
 *     → 点「＋ 添加模型」(.add-model-btn) → 供应商网格(.prov-item)
 *     → 点某个供应商 → 配置表单（供应商/接口类型/接口地址/模型 ID/展示名称/API Key/连通测试）
 *     → 底部「添加模型」保存（POST /api/ai/models，旧的 PUT /me/ai-config 已退役）
 *
 * 迁移原则：保住每条断言背后的产品能力，不保住旧 DOM 形态。
 *   R2 的原诉求「弹窗结构完整（标题/字段/状态徽标/操作按钮）」→ 改为按新动线走一遍并逐层断言
 *   R3 的原诉求「保存能落库且给反馈」→ 改为真实点「添加模型」并断言 POST 200 + toast，随后删掉
 *   R4 的原诉求「关闭重开状态回显正常」→ 状态徽标文案口径跟随新实现（使用中 · xxx / 规则推荐模式）
 */
await case_r('R2', '点开弹窗：标题/状态徽标/添加模型入口/供应商网格/表单字段齐全', async () => {
    await page.click('.chat-head .head-btn[aria-label="模型设置"]');
    const dlg = page.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    const title = (await dlg.locator('.el-dialog__title').innerText()).trim();
    assert(title === '模型设置', `弹窗标题异常: ${title}`);
    assert(await dlg.locator('.cfg-state').count() === 1, '状态徽标缺失');

    // 列表态：有「＋ 添加模型」入口；无模型时弹窗直接进供应商网格态（open_cfg 会把 mode 设成 pick）
    // → 两种态都要兼容，否则本脚本会依赖「账号里有没有模型」这种外部状态
    const add_btn = dlg.locator('.add-model-btn');
    await page.waitForTimeout(600);   // 等供应商注册表异步返回
    const has_add = await add_btn.count() > 0;
    if (has_add) {
        assert((await add_btn.innerText()).includes('添加模型'), '「添加模型」按钮文案异常');
        await add_btn.click();
    }

    // 第一层：供应商网格
    await page.waitForTimeout(500);
    const provs = await dlg.locator('.prov-item').count();
    assert(provs >= 1, `供应商网格为空（${provs} 项）`);

    // 第二层：配置表单（点第一个供应商）
    await dlg.locator('.prov-item').first().click();
    await page.waitForTimeout(500);
    const labels = (await dlg.locator('.el-form-item__label').allInnerTexts()).join(' ');
    for (const need of ['接口地址', '模型 ID', 'API Key']) {
        assert(labels.includes(need), `表单字段缺失「${need}」（现有：${labels}）`);
    }
    assert(await dlg.locator('.cfg-ops button:has-text("添加模型")').count() === 1, '保存按钮缺失');
    await page.screenshot({ path: `${OUT}\\r43-ai-dialog.png` });
});

await case_r('R3', '保存链路：POST /api/ai/models 成功 + toast 提示（结束删除该模型）', async () => {
    const dlg = page.locator('.el-dialog:visible');
    // 表单四个输入框顺序：接口地址 / 模型 ID / 展示名称 / API Key
    const inputs = dlg.locator('.el-form-item .el-input__inner');
    const uniq = `r94-probe-${Date.now().toString(36)}`;
    await inputs.nth(0).fill('https://api.deepseek.com/v1');
    await inputs.nth(1).fill(uniq);
    await inputs.nth(2).fill('r94 走查临时模型');
    await inputs.nth(3).fill('sk-r94-walkthrough-fake-key');
    const [resp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/ai/models') && r.request().method() === 'POST', { timeout: 10000 }),
        dlg.locator('.cfg-ops button:has-text("添加模型")').click(),
    ]);
    const body = await resp.json();
    assert(resp.status() === 200 && body.code === 0, `保存接口异常: ${resp.status()} ${JSON.stringify(body).slice(0, 160)}`);
    await page.waitForSelector('.el-message:visible', { timeout: 5000 });
    const toast = await page.locator('.el-message:visible').first().innerText();
    assert(toast.includes('已添加'), `toast 异常: ${toast}`);

    // 幂等收尾：删掉刚加的临时模型，不留脏数据
    const new_id = body.data?.id;
    assert(new_id, '新增接口未返回模型 id');
    const del = await fetch(`${BASE}/api/ai/models/${new_id}`, { method: 'DELETE', headers: H });
    assert(del.status === 200, `临时模型清理失败: ${del.status}`);
    await page.waitForTimeout(400);
});

await case_r('R4', '关闭重开：弹窗可关、重开后状态徽标正常回显', async () => {
    // 关闭（点 X）
    await page.locator('.el-dialog:visible .el-dialog__headerbtn').click();
    await page.waitForSelector('.el-dialog:visible', { state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    assert(await page.locator('.el-dialog:visible').count() === 0, '弹窗未关闭');
    // 重开：状态徽标应回显（使用中 · xxx 或 规则推荐模式）
    await page.click('.chat-head .head-btn[aria-label="模型设置"]');
    const dlg = page.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    const state = (await dlg.locator('.cfg-state').innerText()).trim();
    assert(state.includes('使用中') || state.includes('规则推荐'), `状态徽标异常: ${state}`);
});

await case_r('R5', '窄屏 390px：弹窗完整可见不溢出（92% 宽口径）', async () => {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(300);
    const dlg = page.locator('.el-dialog:visible');
    const box = await dlg.boundingBox();
    assert(box, '弹窗未渲染');
    assert(box.width <= 390, `弹窗宽超视口: ${box.width}`);
    assert(box.x >= 0 && box.x + box.width <= 390, `弹窗横向溢出: x=${box.x} w=${box.width}`);
    await page.screenshot({ path: `${OUT}\\r43-ai-dialog-mobile.png` });
});

/* 走查结束：恢复 zhangwl 原 AI 配置（幂等收尾） */
try {
    await fetch(`${BASE}/api/me/ai-config`, {
        method: 'PUT', headers: { ...H, 'content-type': 'application/json' },
        body: JSON.stringify({ baseUrl: orig.baseUrl, model: orig.model }),
    });
    console.log('  已恢复原 AI 配置');
} catch { /* 恢复失败不影响走查结论 */ }

await browser.close();
console.log(`\n=== 结果：${pass} 通过 / ${fail} 失败 ===`);
process.exit(fail ? 1 : 0);
