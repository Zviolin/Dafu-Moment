/**
 * r40 走查：地图注记层瓦片实测 + AI 模型设置入口（node 直跑）
 * 运行：node tests/walkthrough-r40.test.mjs
 * 前置：docker compose up -d --build（前端 http://localhost:8095）
 *
 * r94 迁移：地图实现已从 Leaflet 换成自研轻量瓦片地图 tile-map.vue，底图走高德官方栅格
 *   （scale=1&style=8&lang=zh_cn），不再有 scl=2 超采样层。旧断言（512 物理像素、Leaflet
 *   ToolBar、.cfg-card 折叠卡）全部失效；这里按新实现重写，保留「注记层真的加载成功、
 *   放大后无空瓦片、模型设置入口可达」这三个真诉求。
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
// deviceScaleFactor=2 模拟高分屏：512 物理瓦片在 256 CSS 格上应逐物理像素锐利
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(([t, u]) => {
    localStorage.setItem('fk_token', t);
    localStorage.setItem('fk_user', JSON.stringify(u));
}, [TOKEN, USER]);

console.log('=== r40 走查（chromium 1280x800 DPR=2） ===');

/**
 * 等待注记瓦片集稳定：连续两次采样 DOM 快照一致且无加载失败项
 * 规避缩放动画中「新 img 未加载完就被断言」的竞态
 * @returns {Promise<{imgs: Array<{z:string, w:number, src:string}>, stable: boolean}>}
 */
async function wait_tiles_stable() {
    let last = '';
    for (let i = 0; i < 12; i++) {
        /* r94 迁移：地图实现已从 Leaflet 换成自研轻量瓦片地图 tile-map.vue，
         * 瓦片元素由 img.leaflet-tile 变为 img.tmap-tile。
         * 底图走高德官方栅格（webrd0{1-4}.is.autonavi.com，scale=1&style=8&lang=zh_cn），
         * 不再有「scl=2 超采样」这一层 —— 旧断言描述的 512 物理像素能力在新方案下不存在，
         * 因此这里改为验证新方案真正要保证的东西：注记层瓦片真的加载成功（naturalWidth>0）。
         */
        const snap = await page.evaluate(() => [...document.querySelectorAll('img.tmap-tile')]
            .filter((i) => i.src.includes('style=8'))
            .map((i) => `${i.src.match(/z=(\d+)/)?.[1]}:${i.naturalWidth}`)
            .sort().join('|'));
        const zeroCnt = snap.split('|').filter((s) => s.endsWith(':0')).length;
        if (snap === last && snap.length > 0 && zeroCnt === 0) {
            return { stable: true, imgs: snap.split('|').map((s) => ({ z: s.split(':')[0], w: Number(s.split(':')[1]) })) };
        }
        last = snap;
        await page.waitForTimeout(600);
    }
    const snap = last.split('|').map((s) => ({ z: s.split(':')[0], w: Number(s.split(':')[1]) }));
    return { stable: false, imgs: snap };
}

await case_r('R1', '/map 注记层瓦片全部加载成功（style=8 中文注记、naturalWidth=256）', async () => {
    await page.goto(`${BASE}/map`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.tmap-pin .pin', { timeout: 10000 });
    const { stable, imgs } = await wait_tiles_stable();
    assert(imgs.length > 0, '未见注记瓦片');
    // 高德栅格 scale=1 的瓦片边长固定 256
    assert(imgs.every((i) => i.w === 256), `注记瓦片宽度异常: ${JSON.stringify(imgs.filter((i) => i.w !== 256))}`);
    assert(stable, `瓦片 12 轮采样后仍有加载失败/未完成项: ${imgs.filter((i) => i.w === 0).length} 张`);
    // 底图 URL 必须带中文注记参数（lang=zh_cn + style=8）
    const zh = await page.evaluate(() => [...document.querySelectorAll('img.tmap-tile')]
        .filter((i) => i.src.includes('lang=zh_cn') && i.src.includes('style=8')).length);
    assert(zh > 0, '瓦片 URL 缺 lang=zh_cn / style=8（中文注记层未启用）');
    await page.screenshot({ path: `${OUT}\\r40-map-z17.png` });
});

await case_r('R2', '放大两级后层级真的 +2 且注记瓦片仍有内容（无空瓦片断层）', async () => {
    /* r94 迁移：初始视野由 fit_all() 按 68 个点位自动框定，实测落在 z=13（不是固定的 16），
     * 所以不能断言「绝对层级 ≥17」，改为断言「相对初始层级 +2」—— 这才是缩放控件该保证的能力。
     */
    const z_of = () => page.evaluate(() => {
        const zs = [...new Set([...document.querySelectorAll('img.tmap-tile')]
            .map((i) => Number(i.src.match(/z=(\d+)/)?.[1]))
            .filter((n) => Number.isFinite(n)))];
        return zs;
    });
    const z_before = Math.max(...(await z_of()).filter((z) => Number.isFinite(z)));
    assert(Number.isFinite(z_before), `初始层级读取失败: ${await z_of()}`);
    // r94：Leaflet ToolBar → tile-map 自带缩放控件
    const zoomIn = page.locator('.tmap-zoom button[aria-label="放大"]');
    for (let i = 0; i < 2; i++) { await zoomIn.click(); await page.waitForTimeout(900); }
    const { stable, imgs } = await wait_tiles_stable();
    assert(imgs.length > 0, '放大后未见注记瓦片');
    const zs = [...new Set(imgs.map((i) => Number(i.z)))];
    assert(zs.every((z) => z === z_before + 2), `放大两级后层级应为 ${z_before + 2}，实际 ${zs.join(',')}`);
    assert(imgs.every((i) => i.w === 256), `放大后注记瓦片加载失败: ${JSON.stringify(imgs.filter((i) => i.w !== 256))}`);
    assert(stable, '放大后瓦片 12 轮采样未稳定');
    await page.screenshot({ path: `${OUT}\\r40-map-z18.png` });
});

await case_r('R3', '/ai 模型设置弹窗可开 + 状态徽标 + 个人中心无 AI 设置残留', async () => {
    await page.goto(`${BASE}/ai`, { waitUntil: 'networkidle', timeout: 30000 });
    /* r94 迁移：模型设置已从页内折叠卡（.cfg-card / .cfg-head / .cfg-body）收进弹窗，
     * 入口是会话头的「模型设置」图标按钮（.chat-head .head-btn[aria-label="模型设置"]）。
     * 产品能力不变：①有状态徽标 ②能打开配置区 ③个人中心不再重复放 AI 设置入口。
     */
    await page.waitForSelector('.chat-head', { timeout: 10000 });
    await page.click('.chat-head .head-btn[aria-label="模型设置"]');
    const dlg = page.locator('.el-dialog:visible');
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    const state = (await dlg.locator('.cfg-state').innerText()).trim();
    assert(state.includes('模式') || state.includes('使用中'), `状态徽标=${state}`);
    /* 配置区是异步渲染的（供应商注册表要等 /api/ai/providers 回来），
     * 弹窗刚可见时内部还是空的 —— 必须等一个具体元素出现再数，否则会误判成「无配置区」。
     */
    await dlg.locator('.prov-item, .model-item, .add-model-btn').first()
        .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    const cfg_ok = (await dlg.locator('.prov-item').count()) + (await dlg.locator('.model-item').count())
        + (await dlg.locator('.add-model-btn').count());
    assert(cfg_ok > 0, '弹窗内无任何可交互配置区（供应商网格/模型列表/添加模型入口均为 0）');
    await page.screenshot({ path: `${OUT}\\r40-ai-cfg.png` });

    // 个人中心不再残留 AI 设置入口（r94：入口分组里应无「AI 设置」项）
    await page.goto(`${BASE}/me`, { waitUntil: 'networkidle', timeout: 30000 });
    const me_text = await page.locator('.entry-groups').innerText();
    assert(!me_text.includes('AI 设置'), '个人中心仍残留 AI 设置入口');
    // AI 助手入口已统一到右下角悬浮包子
    const fab = await page.locator('.ai-float').count();
    assert(fab > 0, '缺少右下角悬浮 AI 入口');
});

await browser.close();

console.log('---');
console.log(`结果: ${pass} passed, ${fail} failed, 共 ${pass + fail} 例`);
console.log(`截图目录: ${OUT}`);
fs.writeFileSync(`${OUT}\\walkthrough-r40-result.json`, JSON.stringify(results, null, 2));
if (fail > 0) process.exit(1);
