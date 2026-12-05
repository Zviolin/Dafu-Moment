/**
 * 大福食刻 DAFU MOMENT E2E 验收（E2E 编号用例 + 三视口回归，node 直跑）
 * 运行：node tests/e2e-verify.test.mjs
 * 前置：docker compose up -d --build（http://localhost:8095）
 * 产物：C:\Users\Zviolin\AppData\Local\Temp\lb-e2e\*.png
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
 * 登记一个 E2E 用例
 * @param {string} id - E2E-xx
 * @param {string} desc
 * @param {Function} fn
 */
async function case_e2e(id, desc, fn) {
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

/**
 * 断言
 */
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e).slice(0, 120)));

/** 取校内食堂（type=0）作为详情页样本；旧种子「美岐食区」已下线，按数据实际取第一个 */
const canteens = await (await fetch(`${BASE}/api/canteens`)).json();
const MQ_ID = (canteens.data.find((c) => c.name.includes('美岐'))
    || canteens.data.find((c) => Number(c.type) === 0)
    || canteens.data[0]).id;
/** 点位总数（v2.0 四类型点位，数量由种子决定，标记数断言据此放宽） */
const POINT_COUNT = canteens.data.length;

console.log('=== DAFU MOMENT E2E 验收（chromium 1280x800） ===');

console.log('[分组] 美食地图（r110+ 统一地图口径：/map 重定向 /search 地图态）');
await case_e2e('E2E-M1', '/map（→/search 地图态）渲染全部点位气泡标记', async () => {
    // r110：/map 已 301 重定向到统一搜索页 /search 的「地图态」（router/index.js），
    // 标记由 tile-map.vue 渲染为 .tmap-pin > .bub 气泡（分数+店名），点击直接跳详情。
    // 旧实现（AMap .pin / .pin-card 详情卡）已不存在 —— 本用例按新 UI 重写。
    await page.goto(`${BASE}/map`, { waitUntil: 'networkidle', timeout: 30000 });
    assert(page.url().includes('/search'), `未重定向到 /search：${page.url()}`);
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
    const pinCount = await page.locator('.tmap-pin .bub').count();
    assert(pinCount >= 10, `气泡标记数=${pinCount}（期望 ≥ 10）`);
    await page.screenshot({ path: `${OUT}\\e2e-m1-map.png` });
});

await case_e2e('E2E-M2', '点击标记气泡直接跳转 /canteen/:id', async () => {
    // 新 UI：气泡点击 = 直接 router.push 详情页（无中间详情卡步骤）
    await page.goto(`${BASE}/search`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
    // 找一个「中心点命中自身」的未遮挡气泡，用 Playwright 原生 click
    const target = await page.evaluate(() => {
        const pins = Array.from(document.querySelectorAll('.tmap-pin'));
        for (const p of pins) {
            const bub = p.querySelector('.bub');
            if (!bub) continue;
            const r = bub.getBoundingClientRect();
            if (!r.width) continue;
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (top && (bub === top || bub.contains(top) || p.contains(top))) {
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            }
        }
        return null;
    });
    assert(target, '找不到未遮挡的标记气泡');
    await page.mouse.click(target.x, target.y);
    await page.waitForURL(/\/canteen\/\d+/, { timeout: 10000 });
    await page.waitForSelector('h1', { timeout: 8000 });
    const h1 = await page.locator('h1').first().textContent();
    assert(h1.trim().length > 0, '食区详情页 h1 为空');
});

await case_e2e('E2E-M3', `/search?focus=${MQ_ID} 直达聚焦该点位`, async () => {
    // 新 UI：?focus=id 时地图只画该点位气泡（search-view focus_id 逻辑）
    await page.goto(`${BASE}/map?focus=${MQ_ID}`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
    const n = await page.locator('.tmap-pin .bub').count();
    assert(n === 1, `聚焦态应只有 1 个气泡，实际 ${n}`);
    const t = await page.locator('.tmap-pin .bub').first().textContent();
    assert(t.trim().length > 0, '气泡文案为空');
    await page.screenshot({ path: `${OUT}\\e2e-m3-focus.png` });
});

await case_e2e('E2E-M4', '食区详情页「在地图上查看」回链 → /search?focus=', async () => {
    await page.goto(`${BASE}/canteen/${MQ_ID}`, { waitUntil: 'networkidle', timeout: 30000 });
    const link = page.locator('.map-link');
    assert(await link.count() === 1, '缺 map-link');
    await link.click();
    await page.waitForURL(/focus=/, { timeout: 8000 });
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
});

console.log('[分组] 首页就餐场景与搜索承接');
await case_e2e('E2E-C1', '首页就餐场景四格渲染（校内食堂/学生街/周边/外卖）', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    // r94 迁移：首页场景格类名由 .scene-item 改为 .scene-card（合仓统一版重构），
    // 内部结构 .simg img / .t 保持不变 —— 只换容器选择器，断言口径不变。
    await page.waitForSelector('.scene-card', { timeout: 8000 });
    const n = await page.locator('.scene-card').count();
    assert(n >= 4, `场景格数=${n}`);
    const texts = await page.locator('.scene-card .t').allTextContents();
    assert(texts.some((t) => t.includes('食堂')), `场景文案=${texts.join('/')}`);
    const imgs = await page.locator('.scene-card .simg img').count();
    assert(imgs >= n, `场景配图数=${imgs} < 场景数`);
    await page.screenshot({ path: `${OUT}\\e2e-c1-home.png` });
});

await case_e2e('E2E-C2', '点击「学生街」场景 → /list?type=2 列表有卡片', async () => {
    await page.locator('.scene-card', { hasText: '学生街' }).click();
    await page.waitForURL(/\/list\?type=2/, { timeout: 8000 });
    // r110：列表卡片类名为 .p-card（list-view.vue），旧 .shopcard 已不存在
    await page.waitForSelector('.p-card', { timeout: 8000 });
    const total = await page.locator('.p-card').count();
    assert(total > 0, '列表为空');
    await page.screenshot({ path: `${OUT}\\e2e-c2-list.png` });
});

await case_e2e('E2E-C3', '顶部搜索框 → /search 且初始无品类筛选', async () => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    // r94 迁移：顶栏搜索框不再直接路由跳转，而是调起全站统一搜索弹窗
    // （App.vue 的 open_search() → search store），提交后才跳 /search。
    // 这里走真实用户路径：点搜索框 → 弹窗输入 → 回车。
    await page.locator('.search-box').click();
    await page.waitForSelector('.sd-input', { timeout: 8000 });
    await page.locator('.sd-input').fill('闽菜');
    await page.locator('.sd-input').press('Enter');
    await page.waitForURL(/\/search/, { timeout: 8000 });
    assert(!page.url().includes('category='), `URL 意外带品类: ${page.url()}`);
    // 带关键词时搜索页走「结果态」：结果网格 + 菜品卡（dish-card 根类名是 .dish-item）；
    // .wordrow（热搜引导词）只在无结果空态或地图态浮层出现，此处不适用。
    await page.waitForSelector('.result-grid', { timeout: 8000 });
    const cards = await page.locator('.result-grid .dish-item').count();
    assert(cards > 0, `「闽菜」结果数为 0（搜索承接失效）`);
});

await case_e2e('E2E-C4', '顶栏「地图」入口跳转统一搜索页地图态', async () => {
    // r110：顶栏入口文案为「地图」（App.vue nav-links），目标 /search（地图态）
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.locator('.nav-links a', { hasText: '地图' }).click();
    await page.waitForURL(/\/search/, { timeout: 8000 });
    await page.waitForSelector('.tmap-pin .bub', { timeout: 15000 });
});

console.log('[分组] 三视口响应式回归（375 / 768 / 1280）');
for (const [name, w, h] of [['m375', 375, 812], ['t768', 768, 1024], ['d1280', 1280, 800]]) {
    await case_e2e(`E2E-V-${name}`, `${w}x${h} 首页/地图/搜索无横向溢出且无 JS 报错`, async () => {
        const c2 = await browser.newContext({ viewport: { width: w, height: h } });
        const p2 = await c2.newPage();
        const errs = [];
        p2.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));
        try {
            for (const path of ['/', '/map', `/search?category=${encodeURIComponent('闽菜')}`]) {
                await p2.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
                await p2.waitForTimeout(600);
                const m = await p2.evaluate(() => ({
                    sw: document.documentElement.scrollWidth,
                    cw: document.documentElement.clientWidth,
                }));
                assert(m.sw <= m.cw + 1, `${path} 横向溢出 sw=${m.sw} cw=${m.cw}`);
            }
            await p2.goto(`${BASE}/map`, { waitUntil: 'networkidle' });
            await p2.waitForTimeout(500);
            await p2.screenshot({ path: `${OUT}\\vp-${name}-map.png` });
            assert(errs.length === 0, `JS 报错: ${JSON.stringify(errs)}`);
        } finally {
            await c2.close();
        }
    });
}

await browser.close();

// 汇总
console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
console.log(`截图目录: ${OUT}`);
if (consoleErrors.length) console.log(`(主页面 pageerror: ${consoleErrors.length})`);
fs.writeFileSync(`${OUT}\\result.json`, JSON.stringify(results, null, 2));
if (fail > 0) process.exit(1);
