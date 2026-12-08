/**
 * r41 走查：地图中文注记恢复（单层 wprd scl=1 style=7 带注记街道图）
 * 运行：node tests/walkthrough-r41.test.mjs
 * 前置：docker compose up -d --build（前端 http://localhost:8095）
 *
 * 教训修正（r40 假阳性）：naturalWidth 只证明图片加载成功，空白占位瓦片（192~215B）同样通过；
 * 本轮改在 node 侧回源取瓦片字节大小断言内容非空（有字街道图 >3KB，空白占位 <1KB）。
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
        results.push({ id, desc, ok: false, msg: String(e.message || e).slice(0, 200) });
        console.log(`  [FAIL] ${id} ${desc} -> ${String(e.message || e).slice(0, 200)}`);
    }
}

/** 断言 */
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

/* API 登录拿 token（验证码走 DEBUG debugCode 通道），UI 走查用 localStorage 注入免验证码流程 */
const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
const login = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'zhangwl', password: '123456', captchaId: cap.data.captchaId, captchaCode: cap.data.debugCode }),
})).json();
assert(login.data && login.data.token, `API 登录失败: ${JSON.stringify(login).slice(0, 120)}`);
const TOKEN = login.data.token;
const USER = login.data.user;

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [TOKEN, USER]);

console.log('=== r41 走查（chromium 1280x800 DPR=2） ===');

/**
 * 等待地图瓦片稳定并收集底图瓦片 URL（双采样防缩放动画竞态）
 * r94 迁移：地图从 Leaflet 换成自研 tile-map.vue，瓦片元素 img.leaflet-tile → img.tmap-tile，
 *   底图 URL 参数从 scl=1 换成高德官方栅格 scale=1（并带 style=8&lang=zh_cn 中文注记）。
 * @returns {Promise<string[]>} 去重后的瓦片 URL 列表
 */
async function collect_tiles() {
    let last = '';
    for (let i = 0; i < 14; i++) {
        const snap = await page.evaluate(() => [...document.querySelectorAll('img.tmap-tile')]
            .filter((i) => i.src.includes('scale=1'))
            .map((i) => `${i.src}`)
            .sort().join('|'));
        if (snap === last && snap.length > 0) return [...new Set(snap.split('|'))];
        last = snap;
        await page.waitForTimeout(600);
    }
    return [...new Set(last.split('|').filter(Boolean))];
}

/**
 * node 侧回源取瓦片字节（内容非空断言的关键：浏览器 performance API 跨域拿不到 transferSize）
 * @param {string[]} urls
 * @returns {Promise<number[]>} 每张瓦片字节数
 */
async function tile_sizes(urls) {
    const sizes = [];
    for (const u of urls.slice(0, 8)) sizes.push((await (await fetch(u)).arrayBuffer()).byteLength);
    return sizes;
}

await case_r('R1', '地图加载且底图全部为带中文注记的栅格瓦片（style=8&lang=zh_cn，内容非空）', async () => {
    await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.tmap-tile', { timeout: 20000 });
    const urls = await collect_tiles();
    assert(urls.length > 0, '未收集到 scale=1 瓦片');
    // 所有瓦片都必须带中文注记参数（style=8 + lang=zh_cn），否则底图没有路名/餐厅名
    const no_note = urls.filter((u) => !(u.includes('style=8') && u.includes('lang=zh_cn')));
    assert(no_note.length === 0, `${no_note.length} 张瓦片缺中文注记参数（style=8 / lang=zh_cn）: ${no_note.slice(0, 2)}`);
    // 不得再混入 Leaflet 时代的 style=7 纯路网层
    const road_only = await page.evaluate(() => [...document.querySelectorAll('img.tmap-tile')].filter((i) => i.src.includes('style=7')).length);
    assert(road_only === 0, `仍有 ${road_only} 张 style=7 纯路网瓦片（应为 0）`);
    const sizes = await tile_sizes(urls);
    const empty = sizes.filter((s) => s < 3000).length;
    assert(empty === 0, `${empty}/${sizes.length} 张瓦片 <3KB（空白占位，无注记内容）；样本: ${sizes.join(',')}`);
    console.log(`    瓦片字节数样本: ${sizes.join(', ')}（>3KB = 含注记内容）`);
});

await case_r('R2', '放大两级后注记瓦片仍有内容（层级 +2、无空瓦片）', async () => {
    /* r94：初始视野由 fit_all() 自动框定（实测 z=13），所以断言「相对 +2」而非绝对层级 */
    const z_before = await page.evaluate(() => Math.max(...[...document.querySelectorAll('img.tmap-tile')]
        .map((i) => Number(i.src.match(/z=(\d+)/)?.[1])).filter((n) => Number.isFinite(n))));
    assert(Number.isFinite(z_before), '初始层级读取失败');
    // r94：Leaflet ToolBar → tile-map 自带缩放控件
    await page.click('.tmap-zoom button[aria-label="放大"]');
    await page.click('.tmap-zoom button[aria-label="放大"]');
    await page.waitForTimeout(1200);
    const urls = await collect_tiles();
    assert(urls.length > 0, '放大后未收集到瓦片');
    const zs = [...new Set(urls.map((u) => Number(u.match(/z=(\d+)/)[1])))];
    assert(zs.every((z) => z === z_before + 2), `层级应为 ${z_before + 2}，实际: ${zs.join(',')}`);
    const sizes = await tile_sizes(urls);
    const empty = sizes.filter((s) => s < 2000).length;
    assert(empty === 0, `${empty}/${sizes.length} 张瓦片近空白；样本: ${sizes.join(',')}`);
    console.log(`    放大后瓦片层级: ${zs.join(',')}；字节样本: ${sizes.join(', ')}`);
});

await case_r('R3', '截图人工复核中文标注（建平路/餐厅名等）', async () => {
    await page.screenshot({ path: `${OUT}/r41-map-zoomin.png` });
    // r94：Leaflet ToolBar → tile-map 缩放控件
    await page.click('.tmap-zoom button[aria-label="缩小"]');
    await page.click('.tmap-zoom button[aria-label="缩小"]');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/r41-map-default.png` });
    assert(fs.existsSync(`${OUT}/r41-map-default.png`), '截图未生成');
});

console.log(`\n=== 结果: ${pass} 过 / ${fail} 挂 ===`);
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.ok ? '' : ' -> ' + r.msg}`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);
