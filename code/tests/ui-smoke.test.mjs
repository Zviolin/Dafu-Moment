/**
 * Playwright UI 冒烟（UI-*）· 桌面 1280×800 + 移动 390×844 + 平板 768×1024
 *
 * 覆盖 8 条主流程：首页 → 登录 → 搜索 → 地图 → 详情 → 社区 → 我的/宠物/AI → 管理后台
 * 约定：
 *   - 每条用例失败自动截图到 report/screenshots/ui-<编号>.png，并保存 trace 到 report/screenshots/ui-<编号>-trace.zip
 *   - 关键页面成功截图也落盘（home/map/detail/pet/ai/admin/mobile-home），供报告引用
 *   - 断言同时检查：DOM 关键元素存在 + 关键文案/数量 + 无未捕获 JS 异常
 *   - 使用「真实 UI 登录」：拦截 /api/auth/captcha 响应拿 debugCode（仅测试环境 DEBUG=true）
 *
 * 运行：node ui-smoke.test.mjs      （需 8095 前端 + 后端 DEBUG=true + Playwright chromium）
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { chromium_exe } from './_playwright-exe.mjs';
import { create_suite, create_api, assert, assert_eq, reset_rate_limit, REPORT_DIR } from './_test-kit.mjs';

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const api = create_api(BASE);
const S = create_suite({ key: 'ui-smoke', title: 'Playwright UI 冒烟（桌面 + 移动 + 平板）', layer: 'UI', base: BASE });
const SHOTS = path.join(REPORT_DIR, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

reset_rate_limit();
const EXE = chromium_exe();
assert(EXE && fs.existsSync(EXE), `未找到 Chromium 可执行文件: ${EXE}`);
const browser = await chromium.launch({ executablePath: EXE, headless: true });

/** 通过 API 登录演示账号，返回 {token,user}（用于注入登录态） */
async function api_login(username, password) {
    return api.login(username, password);
}

/** 创建带登录态的 context/page（localStorage 注入 fk_token / fk_user） */
async function logged_in_page(login_data, viewport = { width: 1280, height: 800 }) {
    const ctx = await browser.newContext({ viewport });
    await ctx.addInitScript(([t, u]) => {
        localStorage.setItem('fk_token', t);
        localStorage.setItem('fk_user', u);
    }, [login_data.token, JSON.stringify(login_data.user)]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 160)));
    return { ctx, page, errors };
}

/** 带失败截图 + trace 的执行包装 */
async function run_ui(id, desc, fn, opts = {}) {
    await S.case_it(id, desc, async () => {
        const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 800 } });
        await ctx.tracing.start({ screenshots: true, snapshots: true });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 160)));
        try {
            await fn(page, errors, ctx);
        } catch (e) {
            try { await page.screenshot({ path: path.join(SHOTS, `ui-${id}.png`) }); } catch { /* 忽略 */ }
            try { await ctx.tracing.stop({ path: path.join(SHOTS, `ui-${id}-trace.zip`) }); } catch { /* 忽略 */ }
            await ctx.close();
            throw e;
        }
        await ctx.tracing.stop();
        await ctx.close();
    }, opts);
}

let STU = null;   // 学生演示账号登录态
let ADMIN = null; // 管理员演示账号登录态
let SAMPLE_CANTEEN_ID = 1;

console.log(`\n=== Playwright UI 冒烟（${BASE}，chromium ${EXE}） ===\n`);
{
    const canteens = (await api.req('GET', '/api/canteens')).data;
    const c0 = canteens.find((c) => Number(c.type) === 0) || canteens[0];
    SAMPLE_CANTEEN_ID = c0.id;
}

/* ══════════════ 1. 首页 ══════════════ */
await run_ui('UI-001', '首页：品牌顶栏 + 就餐场景四格 + 推荐菜品卡渲染，无 JS 异常', async (page, errors) => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.scene-card', { timeout: 10000 });
    await page.waitForSelector('.dishcard', { timeout: 10000 });
    const info = await page.evaluate(() => ({
        title: document.title,
        scenes: Array.from(document.querySelectorAll('.scene-card .t')).map((x) => x.textContent.trim()),
        cards: document.querySelectorAll('.dishcard').length,
        topbar: !!document.querySelector('.topbar'),
    }));
    assert(info.title.length > 0, '页面标题为空');
    assert(info.topbar, '顶栏未渲染');
    assert_eq(info.scenes.length, 4, '就餐场景格数');
    for (const need of ['校内食堂', '学生街', '永嘉天地', '校外周边']) {
        assert(info.scenes.includes(need), `场景格缺少「${need}」（现有 ${info.scenes.join('/')}）`);
    }
    assert(info.cards >= 6, `推荐菜品卡应 >= 6，实际 ${info.cards}`);
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
    await page.screenshot({ path: path.join(SHOTS, 'ui-home-desktop.png') });
}, { group: '首页', priority: 'P0' });

/* ══════════════ 2. 真实 UI 登录 ══════════════ */
await run_ui('UI-002', '登录流程：/login 填演示账号 + 验证码（拦截 captcha 响应取 debugCode）→ 跳转首页并写入 token', async (page, errors) => {
    let last_captcha = null;
    page.on('response', async (resp) => {
        if (resp.url().includes('/api/auth/captcha')) {
            try { const j = await resp.json(); if (j && j.data) last_captcha = j.data; } catch { /* 忽略 */ }
        }
    });
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.login-card input', { timeout: 10000 });
    // 等验证码接口返回（页面挂载时自动请求）
    for (let i = 0; i < 40 && !last_captcha; i++) await page.waitForTimeout(100);
    assert(last_captcha && last_captcha.debugCode, '未拦截到验证码 debugCode（后端需 DEBUG=true）');
    await page.locator('input[placeholder="用户名 / 学号"]').fill('zhangwl');
    await page.locator('input[placeholder="密码"]').fill(process.env.DAFU_STUDENT_PASSWORD || '123456');
    await page.locator('input[placeholder="验证码"]').first().fill(last_captcha.debugCode);
    await page.locator('.submit-btn').first().click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await page.waitForSelector('.topbar', { timeout: 10000 });
    const st = await page.evaluate(() => ({
        token: localStorage.getItem('fk_token') || '',
        user: localStorage.getItem('fk_user') || '',
        path: location.pathname,
    }));
    assert(st.token.length > 20, '登录后 localStorage 未写入 fk_token');
    assert(st.user.includes('zhangwl'), `fk_user 未写入或用户不符: ${st.user.slice(0, 80)}`);
    assert_eq(st.path, '/', '登录后应跳转首页');
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
}, { group: '登录', priority: 'P0' });

/* ══════════════ 3. 搜索弹窗 ══════════════ */
await run_ui('UI-003', '搜索：顶栏搜索框 → 统一搜索弹窗输入「闽菜」回车 → /search 结果网格出现菜品卡', async (page, errors) => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.locator('.search-box').click();
    await page.waitForSelector('.sd-input', { timeout: 8000 });
    await page.locator('.sd-input').fill('闽菜');
    await page.locator('.sd-input').press('Enter');
    await page.waitForURL(/\/search/, { timeout: 10000 });
    await page.waitForSelector('.result-grid .dish-item', { timeout: 10000 });
    const n = await page.locator('.result-grid .dish-item').count();
    assert(n > 0, '「闽菜」搜索结果菜品卡为 0');
    assert(!page.url().includes('category='), `URL 不应带 category: ${page.url()}`);
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
}, { group: '搜索', priority: 'P0' });

/* ══════════════ 4. 地图 ══════════════ */
await run_ui('UI-004', '地图：/map 重定向 /search 地图态，气泡标记 ≥10；点「食堂」筛选后标记收敛', async (page, errors) => {
    await page.goto(`${BASE}/map`, { waitUntil: 'networkidle', timeout: 30000 });
    assert(page.url().includes('/search'), `未重定向到 /search: ${page.url()}`);
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
    const before = await page.locator('.tmap-pin .bub').count();
    assert(before >= 10, `初始气泡标记应 >=10，实际 ${before}`);
    await page.locator('.pill-chip', { hasText: '食堂' }).click();
    await page.waitForTimeout(800);
    const after = await page.locator('.tmap-pin .bub').count();
    assert(after > 0 && after < before, `点「食堂」后标记应收敛（${before} → ${after}）`);
    const on = (await page.locator('.pill-chip.on').innerText()).trim();
    assert(on.includes('食堂'), `选中态应为食堂，实际 ${on}`);
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
    await page.screenshot({ path: path.join(SHOTS, 'ui-map-desktop.png') });
}, { group: '地图', priority: 'P0' });

/* ══════════════ 5. 详情页 ══════════════ */
await run_ui('UI-005', '点位详情：/canteen/:id 标题与写评价入口存在，地图回链跳 /search?focus=', async (page, errors) => {
    await page.goto(`${BASE}/canteen/${SAMPLE_CANTEEN_ID}`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('h1', { timeout: 10000 });
    const h1 = (await page.locator('h1').first().innerText()).trim();
    assert(h1.length > 0, '详情页标题为空');
    assert(await page.locator('.write-btn').count() >= 1, '缺少写评价按钮');
    const link = page.locator('.map-link');
    assert_eq(await link.count(), 1, '缺少「在地图上查看」回链');
    await page.screenshot({ path: path.join(SHOTS, 'ui-detail-desktop.png') });
    await link.click();
    await page.waitForURL(/focus=/, { timeout: 10000 });
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
}, { group: '详情', priority: 'P0' });

/* ══════════════ 6. 社区 ══════════════ */
await run_ui('UI-006', '社区 /circle：热门/最新/关注 三个排序 tab，动态卡片 ≥1 且可点进详情', async (page, errors) => {
    await page.goto(`${BASE}/circle`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.sort-tabs button', { timeout: 10000 });
    await page.waitForSelector('.post-card', { timeout: 10000 });
    const sorts = await page.locator('.sort-tabs button').allInnerTexts();
    assert_eq(sorts.length, 3, '排序 tab 数');
    for (const need of ['热门', '最新', '关注']) assert(sorts.some((s) => s.includes(need)), `缺少排序「${need}」`);
    const cards = await page.locator('.post-card').count();
    assert(cards >= 1, '动态卡片为空');
    await page.locator('.sort-tabs button', { hasText: '热门' }).click();
    await page.waitForTimeout(800);
    assert((await page.locator('.sort-tabs button.on').innerText()).includes('热门'), '热门 tab 未切到选中态');
    assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
}, { group: '社区', priority: 'P1' });

/* ══════════════ 7. 登录态页面（我的 / 宠物 / AI） ══════════════ */
await S.case_it('UI-007', '登录态主流程：我的页两行工具 + 四 Tab；宠物页舞台与投喂入口；AI 页提问得到降级回答', async () => {
    STU = await api_login('zhangwl', process.env.DAFU_STUDENT_PASSWORD || '123456');
    const { ctx, page, errors } = await logged_in_page(STU);
    try {
        // 我的页
        await page.goto(`${BASE}/me`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.tool-block', { timeout: 10000 });
        const blocks = await page.locator('.tool-block h3').allInnerTexts();
        assert_eq(blocks.join(','), '常用工具,更多工具', '我的页工具区应为两行');
        assert_eq(await page.locator('.tool-block').first().locator('.tool-item').count(), 4, '第一行常用工具应固定 4 个');
        assert((await page.locator('.tool-dots button').count()) >= 2, '更多工具分页圆点应 >=2');
        await page.screenshot({ path: path.join(SHOTS, 'ui-me-desktop.png') });
        // 宠物页
        await page.goto(`${BASE}/pet`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.petstage img', { timeout: 10000 });
        assert((await page.locator('.t-title').innerText()).includes('宠物'), '宠物页标题缺失');
        await page.screenshot({ path: path.join(SHOTS, 'ui-pet-desktop.png') });
        // AI 页：输入问题回车 → 出现 AI 回答气泡（无密钥走降级规则推荐）
        await page.goto(`${BASE}/ai`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.ask-input textarea', { timeout: 10000 });
        const before = await page.locator('.msg').count();
        await page.locator('.ask-input textarea').fill('推荐一个 10 元以内的麻辣烫');
        await page.locator('.ask-input textarea').press('Enter');
        // 等待「思考中」气泡消失且出现新的正式回答气泡
        await page.waitForFunction(
            (n) => document.querySelectorAll('.msg').length >= n + 2 && !document.querySelector('.msg .text.thinking'),
            before,
            { timeout: 20000 },
        );
        const ai_text = await page.locator('.msg.ai .text:not(.thinking)').last().innerText();
        assert(ai_text.length > 0, `AI 回答为空: ${ai_text.slice(0, 60)}`);
        assert(/推荐|找到|麻辣烫|元/.test(ai_text), `AI 回答内容异常: ${ai_text.slice(0, 80)}`);
        await page.screenshot({ path: path.join(SHOTS, 'ui-ai-desktop.png') });
        assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
    } finally {
        await ctx.close();
    }
}, { group: '登录态页面', priority: 'P0' });

/* ══════════════ 8. 管理后台 ══════════════ */
await S.case_it('UI-008', '管理后台：管理员进入 /admin/dashboard 渲染 6 个 KPI 卡；普通用户访问 /admin 被守卫重定向', async () => {
    ADMIN = await api_login('admin', process.env.DAFU_ADMIN_PASSWORD || 'admin123');
    // 管理员
    {
        const { ctx, page, errors } = await logged_in_page(ADMIN);
        try {
            await page.goto(`${BASE}/admin/dashboard`, { waitUntil: 'networkidle', timeout: 30000 });
            await page.waitForSelector('.kpi', { timeout: 10000 });
            await page.waitForTimeout(600);
            const kpis = await page.locator('.kpi').count();
            assert_eq(kpis, 6, '看板 KPI 卡数量');
            assert(page.url().includes('/admin/dashboard'), `应停留在后台: ${page.url()}`);
            assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
            await page.screenshot({ path: path.join(SHOTS, 'ui-admin-desktop.png') });
        } finally {
            await ctx.close();
        }
    }
    // 普通用户访问后台 → 被守卫踢回首页
    {
        const { ctx, page } = await logged_in_page(STU);
        try {
            await page.goto(`${BASE}/admin/dashboard`, { waitUntil: 'networkidle', timeout: 30000 });
            await page.waitForTimeout(800);
            assert(!page.url().includes('/admin'), `普通用户不应进入后台: ${page.url()}`);
        } finally {
            await ctx.close();
        }
    }
}, { group: '管理后台', priority: 'P0' });

/* ══════════════ 9. 移动端 / 平板响应式 ══════════════ */
await S.case_it('UI-009', '移动端 390×844：首页/地图/社区/宠物/我的 无横向溢出、无 JS 异常；搜索页顶栏隐藏', async () => {
    const { ctx, page, errors } = await logged_in_page(STU, { width: 390, height: 844 });
    try {
        for (const p of ['/', '/circle', '/pet', '/me']) {
            await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 30000 });
            await page.waitForTimeout(600);
            const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            assert(m <= 1, `${p} 移动端横向溢出 ${m}px`);
        }
        await page.goto(`${BASE}/search`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(600);
        const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert(m <= 1, `/search 移动端横向溢出 ${m}px`);
        const topbar = await page.evaluate(() => {
            const tb = document.querySelector('.topbar');
            return tb ? getComputedStyle(tb).display : null;
        });
        assert(topbar === null || topbar === 'none', `移动端搜索页顶栏应隐藏，实际 display=${topbar}`);
        assert(await page.locator('.pill-search').isVisible(), '移动端搜索页胶囊搜索应可见');
        await page.screenshot({ path: path.join(SHOTS, 'ui-mobile-search.png') });
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(SHOTS, 'ui-mobile-home.png') });
        assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
    } finally {
        await ctx.close();
    }
}, { group: '响应式', priority: 'P0' });

await S.case_it('UI-010', '平板 768×1024：首页/地图/搜索 无横向溢出、无 JS 异常', async () => {
    const { ctx, page, errors } = await logged_in_page(STU, { width: 768, height: 1024 });
    try {
        for (const p of ['/', '/map', `/search?category=${encodeURIComponent('闽菜')}`]) {
            await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 30000 });
            await page.waitForTimeout(600);
            const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            assert(m <= 1, `${p} 平板横向溢出 ${m}px`);
        }
        assert_eq(errors.length, 0, `未捕获 JS 异常: ${errors.join(' | ')}`);
    } finally {
        await ctx.close();
    }
}, { group: '响应式', priority: 'P1' });

await browser.close();
const out = S.write({ screenshots_dir: 'report/screenshots' });
process.exit(out.fail > 0 ? 1 : 0);
