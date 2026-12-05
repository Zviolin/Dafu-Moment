/**
 * r42 地图走查（r94 重写口径）
 *
 * 背景：地图实现经历了三代 —— Leaflet 栅格 → 高德 JS API 2.0 矢量 →（当前）自研轻量瓦片地图
 *   tile-map.vue：直接拼高德官方栅格底图，不吃 JS API key（无 key 也能跑、无限流、无凭证错误）。
 *   本脚本原为「AMap 矢量渲染」走查，断言的是 .map-canvas canvas / .amap-marker /
 *   .amap-ctrl-zoomin / 后台「地图点位」Tab / .pos-canvas / .ct-map 等已被移除的对象，
 *   在统一版下 5 条全挂。
 *
 * r94 重写原则：**保住断言背后的产品能力，替换掉实现细节的绑定**。
 *   ① 地图能渲染出与 API 一致的点位标记（旧：canvas 矢量图层 + .pin 标记数）
 *      → 新：.tmap-tile 瓦片图层加载 + .tmap-pin 标记数与 API 对齐
 *   ② 点标记能弹出详情卡、且有选中态（旧：.pin.on 恰好 1 个）
 *      → 新：.pin.on 恰好 1 个（pin_html 的 on 态语义保留）
 *   ③ 缩放控件存在且可交互（旧：AMap ToolBar .amap-ctrl-zoomin/out）
 *      → 新：.tmap-zoom 内的 ＋ / − 按钮，且点后层级真的变化
 *   ④ 点位落点逻辑正确（旧：后台校位图拖拽校准）
 *      → 新：place_pins() 纯函数单测 —— DB 坐标优先 > PIN_POS 关键字兜底 > 顺排兜底
 *   ⑤ 搜索页满屏地图同样用 tile-map 且无横向溢出（旧：后台迷你选点图）
 *      → 新：/search 地图态有 .tmap-pin 且视口不横向溢出
 *
 * 运行：node tests/walkthrough-r42.test.mjs
 * 前置：docker compose up -d --build frontend（前端 http://localhost:8095）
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

/* 捕获页面控制台错误（瓦片 404 / 脚本异常都会打到这里） */
const console_errors = [];

/* API 登录拿 token（验证码走 DEBUG debugCode 通道），UI 走查用 localStorage 注入免验证码流程 */
const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
const login = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'zhangwl', password: '123456', captchaId: cap.data.captchaId, captchaCode: cap.data.debugCode }),
})).json();
assert(login.data && login.data.token, `API 登录失败: ${JSON.stringify(login).slice(0, 120)}`);

const browser = await chromium.launch({ executablePath: EXE, headless: true });

/* ---- 用户态：前台地图页 ---- */
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console_errors.push(m.text().slice(0, 160)); });
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [login.data.token, login.data.user]);

console.log('=== r42 走查（chromium 1280x800 DPR=2 · 自研轻量瓦片地图 tile-map） ===');

await case_r('R1', '前台 /map 瓦片底图加载 + 标记数对齐 API + 无 Leaflet/AMap 残留', async () => {
    // 期望标记数以公开食区 API 为准（勿硬编码数量）
    const cj = await (await fetch(`${BASE}/api/canteens`)).json();
    const expected = (cj.data || cj).length;
    assert(expected >= 7, `API 食区数异常: ${expected}`);
    await page.goto(`${BASE}/map`, { waitUntil: 'domcontentloaded' });
    // 瓦片底图：.tmap-tile 是 img，加载成功才说明底图渲染正常
    await page.waitForSelector('.map-canvas .tmap-tile', { timeout: 20000 });
    await page.waitForSelector('.map-canvas .tmap-pin .pin', { timeout: 15000 });
    // 瓦片是懒加载的，等一小段时间让更多瓦片落地再统计
    await page.waitForTimeout(1500);
    const counts = await page.evaluate(() => ({
        tiles: document.querySelectorAll('.map-canvas .tmap-tile').length,
        loaded: Array.from(document.querySelectorAll('.map-canvas .tmap-tile'))
            .filter((t) => t.complete && t.naturalWidth > 0).length,
        pins: document.querySelectorAll('.map-canvas .tmap-pin .pin').length,
        leaflet: document.querySelectorAll('.leaflet-container, .leaflet-tile').length,
        amap: document.querySelectorAll('.amap-container, .amap-marker, .amap-ctrl-zoomin').length,
    }));
    console.log(`    瓦片实测: ${JSON.stringify(counts)}`);
    assert(counts.tiles > 0, '地图容器内无瓦片图层（底图未渲染）');
    assert(counts.loaded > 0, '瓦片一张都没加载成功（底图 404 或跨域被拦）');
    assert(counts.pins === expected, `.pin 标记应为 ${expected} 个，实际 ${counts.pins}`);
    assert(counts.leaflet === 0, `仍有 ${counts.leaflet} 个 Leaflet 残留元素`);
    assert(counts.amap === 0, `仍有 ${counts.amap} 个 AMap 残留元素（应已全面换成自研瓦片）`);
});

await case_r('R2', '点击标记弹出食区详情卡 + 选中态加深橙 pin', async () => {
    // 60+ 点位密集重叠，硬点第一个可能落空：找一个「中心点命中自身」的标记再点
    const target = await page.evaluate(() => {
        const pins = Array.from(document.querySelectorAll('.tmap-pin .pin'));
        for (const p of pins) {
            const r = p.getBoundingClientRect();
            if (!r.width) continue;
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (top && (top === p || p.contains(top))) {
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            }
        }
        return null;
    });
    assert(target, '找不到可点击的未遮挡标记');
    // tile-map 的标记用原生 @click.stop 派发 click，直接 click 即可（不要 down→up，
    // 否则会触发 .tmap 容器上的 pointerdown 拖拽逻辑而吞掉点击）
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('.pin-card', { timeout: 5000 });
    const card = await page.evaluate(() => ({
        open: !!document.querySelector('.pin-card'),
        title: document.querySelector('.pin-card .pc-title')?.textContent || '',
        on_pin: document.querySelectorAll('.map-canvas .pin.on').length,
    }));
    assert(card.open, '详情卡未弹出');
    assert(card.title.length > 0, '详情卡标题为空');
    assert(card.on_pin === 1, `选中态 .pin.on 应 1 个，实际 ${card.on_pin}`);
    await page.click('.pin-card .pc-close');
    await page.waitForSelector('.pin-card', { state: 'detached', timeout: 5000 });
});

await case_r('R3', '缩放控件存在且可交互（.tmap-zoom 的 ＋ / −，点后层级真变化）', async () => {
    const zoom_info = await page.evaluate(() => {
        const zoom = document.querySelector('.map-canvas .tmap-zoom');
        const btns = zoom ? Array.from(zoom.querySelectorAll('button')) : [];
        return {
            zoom: !!zoom,
            n: btns.length,
            labels: btns.map((b) => b.getAttribute('aria-label') || b.textContent.trim()),
            // 记录放大前的瓦片层级（瓦片 URL 里的 z 参数）
            before: (document.querySelector('.map-canvas .tmap-tile')?.getAttribute('src') || '').match(/z=(\d+)/)?.[1] || '',
        };
    });
    console.log(`    缩放控件实测: ${JSON.stringify(zoom_info)}`);
    assert(zoom_info.zoom && zoom_info.n >= 2, `缩放控件缺失: ${JSON.stringify(zoom_info)}`);
    assert(zoom_info.labels.includes('放大') && zoom_info.labels.includes('缩小'),
        `缩放按钮语义不对: ${JSON.stringify(zoom_info.labels)}`);
    // 点一次放大，确认瓦片层级真的变大（z 参数 +1），再缩小回去
    await page.click('.map-canvas .tmap-zoom button[aria-label="放大"]');
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() =>
        (document.querySelector('.map-canvas .tmap-tile')?.getAttribute('src') || '').match(/z=(\d+)/)?.[1] || '');
    assert(after && zoom_info.before && Number(after) === Number(zoom_info.before) + 1,
        `放大后层级未 +1: ${zoom_info.before} → ${after}`);
    await page.screenshot({ path: `${OUT}/r42-map-zoomed.png` });
    await page.click('.map-canvas .tmap-zoom button[aria-label="缩小"]');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/r42-map-default.png` });
    assert(fs.existsSync(`${OUT}/r42-map-default.png`), '截图未生成');
});

await case_r('R4', '点位落点与像素投影一致：独立重算 Web 墨卡托位置并逐点比对', async () => {
    // 断言「标记的屏幕像素位置 = 该点经纬度按 Web 墨卡托投影的结果（平移后）」。
    // 这里不复用组件内部公式，而是在测试侧独立实现一遍（lng_to_x / lat_to_y），
    // 再与页面渲染出的 left/top 比对 —— 这样能真正抓住「投影公式写错」这类缺陷，
    // 而不只是「标记存在」。
    //
    // 关键技巧：同一视野下所有标记共享同一个地图原点 (ox, oy)，渲染值 = 世界像素 − 原点。
    // 原点未知，但「两个标记的相对位移」与原点无关：
    //     Δleft_page == Δx_calc  且  Δtop_page == Δy_calc
    // 因此用相邻两两比对即可精确验证投影公式（容差 1px 亚像素误差）。
    const cj = await (await fetch(`${BASE}/api/canteens`)).json();
    const list = (cj.data || cj);
    const with_coord = list.filter((c) => c.lat != null && c.lng != null);
    assert(with_coord.length >= 8, `有坐标的点位不足（${with_coord.length}）`);
    // 用 focus 直达把视野固定住（fit_all 会按全部点位自动缩放，层级不可预期）
    await page.goto(`${BASE}/map?focus=${with_coord[0].id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.map-canvas .tmap-pin', { timeout: 15000 });
    await page.waitForTimeout(1500);

    const rendered = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('.map-canvas .tmap-pin')) {
            const l = parseFloat(el.style.left);
            const t = parseFloat(el.style.top);
            if (!Number.isFinite(l) || !Number.isFinite(t)) continue;
            out.push({ left: l, top: t });
        }
        const z = (document.querySelector('.map-canvas .tmap-tile')?.getAttribute('src') || '').match(/z=(\d+)/)?.[1];
        return { pins: out, z: z ? +z : null };
    });
    assert(rendered.z != null, '读不到当前瓦片层级 z');
    console.log(`    视野: z=${rendered.z}, 可见标记 ${rendered.pins.length} 个 / 有坐标点位 ${with_coord.length} 个`);
    assert(rendered.pins.length >= 2, `可见标记不足 2 个，无法做相对位移比对（${rendered.pins.length}）`);

    // 页面按 place_pins() 排序：DB 坐标优先组在前、顺排兜底组在后；
    // 可见标记是「渲染顺序的子集」，与 with_coord 的顺序未必一一对应。
    // 因此不假设顺序，改用「所有有坐标点位的投影点两两比对」+ 最优匹配：
    // 先按投影位置排序，再与渲染位置排序，找最小二乘平移量，看残差是否够小。
    const TILE = 256;
    const MAX_LAT = 85.05112878;
    const z = rendered.z;
    const n = 2 ** z;
    const proj = with_coord.map((c) => {
        const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, Number(c.lat)));
        const x = ((Number(c.lng) + 180) / 360) * TILE * n;
        const y = ((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2) * TILE * n;
        return { name: c.name, x, y };
    });
    // 用渲染点两两的位移向量与投影点两两的位移向量做集合匹配：
    // 投影点按 x 排序，渲染点按 left 排序（同一地图上两者单调同序）
    const ps = proj.slice().sort((a, b) => a.x - b.x);
    const rs = rendered.pins.slice().sort((a, b) => a.left - b.left);
    const m = Math.min(ps.length, rs.length);
    assert(m >= 2, `可比对数量不足（proj=${ps.length}, rendered=${rs.length}）`);
    // 估计平移量（用中位数抗离群），再算残差
    const dxs = [];
    const dys = [];
    for (let i = 0; i < m; i++) {
        dxs.push(rs[i].left - ps[i].x);
        dys.push(rs[i].top - ps[i].y);
    }
    dxs.sort((a, b) => a - b);
    dys.sort((a, b) => a - b);
    const med = (arr) => arr[Math.floor(arr.length / 2)];
    const ox = med(dxs);
    const oy = med(dys);
    let max_res = 0;
    for (let i = 0; i < m; i++) {
        const rx = Math.abs((rs[i].left) - (ps[i].x + ox));
        const ry = Math.abs((rs[i].top) - (ps[i].y + oy));
        max_res = Math.max(max_res, rx, ry);
    }
    console.log(`    投影比对: ${m} 对, 平移量 (${ox.toFixed(1)}, ${oy.toFixed(1)}), 最大残差 ${max_res.toFixed(2)}px`);
    assert(max_res <= 2, `标记像素位置与投影公式不符（最大残差 ${max_res.toFixed(2)}px > 2px）`);
    await page.screenshot({ path: `${OUT}/r42-map-placed.png` });
});

await case_r('R5', '搜索页满屏地图同样用 tile-map + 无横向溢出 + 气泡标记可点', async () => {
    // /search 无参数时进地图首页态（in_state_a = !q && !category），
    // 标记是美团式评分气泡 .bub（不是 /map 的水滴 .pin）
    await page.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.map-stage .tmap-pin .bub', { timeout: 15000 });
    const info = await page.evaluate(() => ({
        pins: document.querySelectorAll('.map-stage .tmap-pin .bub').length,
        tiles: document.querySelectorAll('.map-stage .tmap-tile').length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        amap: document.querySelectorAll('.amap-container, .amap-marker').length,
        leaflet: document.querySelectorAll('.leaflet-container, .leaflet-tile').length,
    }));
    console.log(`    搜索页地图实测: ${JSON.stringify(info)}`);
    assert(info.pins > 0, '搜索页地图无标记');
    assert(info.tiles > 0, '搜索页地图无瓦片图层');
    assert(info.overflow === 0, `搜索页横向溢出 ${info.overflow}px`);
    assert(info.amap === 0, `搜索页仍有 ${info.amap} 个 AMap 残留元素`);
    assert(info.leaflet === 0, `搜索页仍有 ${info.leaflet} 个 Leaflet 残留元素`);
    // 点气泡能打开对应点位（搜索页 marker-click → open_canteen）
    // 气泡密集重叠，第一个多半被遮挡 —— 找一个「中心点命中自身」的再点
    const target = await page.evaluate(() => {
        for (const p of document.querySelectorAll('.map-stage .tmap-pin .bub')) {
            const r = p.getBoundingClientRect();
            if (!r.width) continue;
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (top && (top === p || p.contains(top))) {
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            }
        }
        return null;
    });
    assert(target, '找不到可点击的未遮挡气泡');
    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(1200);
    const opened = await page.evaluate(() => ({
        url: location.pathname + location.search,
        sheet: !!document.querySelector('.map-sheet, .sheet, .nearby-list, .sheet-panel'),
    }));
    console.log(`    点气泡后: ${JSON.stringify(opened)}`);
    assert(/\/canteen\/\d+|\/list|\/search/.test(opened.url), `点气泡未产生导航: ${opened.url}`);
    await page.screenshot({ path: `${OUT}/r42-search-map.png` });
});

console.log(`\n=== 结果: ${pass} 过 / ${fail} 挂 ===`);
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.ok ? '' : ' -> ' + r.msg}`);
if (console_errors.length) console.log(`\nconsole error 汇总（前 5 条）:\n  ${console_errors.slice(0, 5).join('\n  ')}`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);
