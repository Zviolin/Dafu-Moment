/**
 * 本轮改动的定点回归（合并共建页 + 我的页分组 + 顶栏组件 + 动效 token）
 *
 * 为什么单独一个脚本：full-smoke / api-integration 只打接口，
 * e2e-verify 只覆盖地图与首页，两者都碰不到这次改的页面。
 *
 * 用法：node verify-consolidation.mjs   （需 8095 前端 + 后端已启动）
 */
import { chromium } from 'playwright-core';
import { chromium_exe } from './_playwright-exe.mjs';

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const results = [];
let failed = 0;

/**
 * 记录一条断言
 * @param {string} name 用例名
 * @param {boolean} ok 是否通过
 * @param {string} [detail] 失败时的补充信息
 */
function check(name, ok, detail = '') {
    results.push({ name, ok, detail });
    if (!ok) failed += 1;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail && !ok ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({ executablePath: chromium_exe() });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

/* ---------- 0. 先拿一个真实登录态 ----------
 * 共建页和我的页都有 meta.auth，未登录会被守卫送去 /login，后面的断言全部测不到。
 * 用接口注册一个临时账号（DEBUG=true 时验证码明文下发），再把 token 写进 localStorage。
 */
console.log('[分组] 准备：登录态');
const cap = await (await fetch(`${BASE}/api/auth/captcha`)).json();
if (!cap.data?.debugCode) throw new Error('验证码缺 debugCode —— 后端需以 DEBUG=true 启动');

/**
 * 写入登录态
 * @param {{token:string, user:object}} d 登录返回
 */
async function use_login(d) {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(([tk, u]) => {
        localStorage.setItem('fk_token', tk);
        localStorage.setItem('fk_user', JSON.stringify(u));
    }, [d.token, d.user]);
}

/**
 * 用演示账号登录（不注册：注册接口 5 次/时，反复跑会把自己锁住）
 * @param {string} username
 * @param {string} password
 */
async function login(username, password) {
    const c = (await (await fetch(`${BASE}/api/auth/captcha`)).json()).data;
    const r = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username, password,
            captchaId: c.captchaId, captchaCode: c.debugCode,
        }),
    });
    return r.json();
}

// 普通用户：共建页 / 我的页用
const userLogin = await login('zhangwl', '123456');
if (!userLogin.data?.token) throw new Error(`普通账号登录失败：${userLogin.msg || 'unknown'}`);
await use_login(userLogin.data);
console.log('  [PASS] 普通账号已登录');

// 管理员：/admin 有 meta.admin 守卫，用普通账号会被踢回首页，后台断言全部测不到
const adminLogin = await login('admin', process.env.DAFU_ADMIN_PASSWORD || 'admin123');
const has_admin = !!adminLogin.data?.token;
console.log(`  [${has_admin ? 'PASS' : 'SKIP'}] 管理员登录${has_admin ? '' : `（${adminLogin.msg || '失败'}，后台断言将跳过）`}`);

const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

/* ---------- 1. 旧地址重定向 ---------- */
console.log('[分组] 共建页合并：旧地址保留深链');
const legacy = [
    ['/cobuild', 'point'],
    ['/menu-collect', 'dish'],
    ['/vendor/apply', 'vendor'],
];
for (const [from, type] of legacy) {
    await page.goto(`${BASE}${from}`, { waitUntil: 'networkidle' });
    const url = new URL(page.url());
    check(`${from} → /contribute?type=${type}`, url.pathname === '/contribute' && url.searchParams.get('type') === type,
        `实际 ${page.url()}`);
}

/* ---------- 2. 五种类型切换 ---------- */
console.log('[分组] 共建页：五种提交类型都能切换');
await page.goto(`${BASE}/contribute`, { waitUntil: 'networkidle' });
const kinds = ['新点位', '新档口', '补菜品', '档口入驻', '信息纠错'];
for (const k of kinds) {
    await page.getByRole('tab', { name: k }).click();
    await page.waitForTimeout(150);
    const selected = await page.getByRole('tab', { name: k }).getAttribute('aria-selected');
    check(`切换「${k}」`, selected === 'true');
}

/* ---------- 3. 我的提交记录只渲染一份 ---------- */
console.log('[分组] 共建页：提交记录合并为一份');
const recHeads = await page.locator('.rec-head').count();
check('只有一块「我的提交记录」', recHeads === 1, `实际 ${recHeads} 块`);

/* ---------- 4. 我的页工具区（两行方案） ---------- */
console.log('[分组] 我的页：常用固定一行 + 更多横滑分页');
await page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
const blocks = await page.locator('.tool-block h3').allTextContents();
check('工具区为两行', blocks.length === 2, `实际 ${blocks.join(' / ')}`);
check('行名正确', blocks.join(',') === '常用工具,更多工具', blocks.join(','));

const quick = await page.locator('.tool-block').first().locator('.tool-item').count();
check('第一行固定 4 个高频入口', quick === 4, `实际 ${quick} 个`);

const pages = await page.locator('.tool-page').count();
check('第二行为分页结构', pages >= 2, `实际 ${pages} 页`);
const dots = await page.locator('.tool-dots button').count();
check('分页圆点与页数一致', dots === pages, `圆点 ${dots} / 页 ${pages}`);

// 滑动第二行：点第二个圆点后当前页应切到 2
await page.locator('.tool-dots button').nth(1).click();
await page.waitForTimeout(500);
const hint = await page.locator('.tb-hint').textContent();
check('点圆点可翻到第 2 页', /2\//.test(hint || ''), hint || '');

/* ---------- 5. 顶栏组件 ---------- */
console.log('[分组] PageHeader：返回键与标题统一');
for (const path of ['/collection', '/drafts', '/follows']) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const hasHeader = await page.locator('.ph .icircle').count();
    const title = await page.locator('.ph-title').textContent();
    check(`${path} 使用 PageHeader`, hasHeader === 1 && !!title, `返回键 ${hasHeader} 个，标题 ${title}`);
}

/* ---------- 6. 动效 token 生效 ---------- */
console.log('[分组] 动效：过渡时长来自 token');
await page.goto(`${BASE}/contribute`, { waitUntil: 'networkidle' });
const dur = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur-fast').trim());
check('--dur-fast 已定义', dur === '.12s', dur);

/* ---------- 7. 后台组件按需加载 ---------- */
console.log('[分组] 后台：表格 / 单选 / 图片按需注册');
if (!has_admin) {
    console.log('  [SKIP] 无管理员账号，后台断言跳过');
} else {
await use_login(adminLogin.data);
await page.goto(`${BASE}/admin/dashboard`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const adminOk = !errors.some((e) => e.includes('Failed to resolve component'));
check('后台无「组件未注册」报错', adminOk, errors.filter((e) => e.includes('resolve component')).join('; '));

/* ---------- 7b. 后台内容治理：三页合并 + 五个标签 ---------- */
console.log('[分组] 后台：内容治理合并页');
await page.goto(`${BASE}/admin/moderation`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const tabs = await page.locator('.el-tabs__item').allTextContents();
check('五个标签齐全', tabs.length === 5, tabs.join(' / '));

// 旧地址必须重定向到对应标签
const legacyMap = [
    ['/admin/audit', 'audit'],
    ['/admin/community', 'content'],
    ['/admin/governance', 'reports'],
];
for (const [from, tab] of legacyMap) {
    await page.goto(`${BASE}${from}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    const u = new URL(page.url());
    check(`${from} → ?tab=${tab}`, u.pathname === '/admin/moderation' && u.searchParams.get('tab') === tab, page.url());
}

// 直接带 ?tab=content 进入时，表格必须有数据（曾经因为 el-tabs 不触发 tab-change 而空白）
await page.goto(`${BASE}/admin/moderation?tab=content`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const rows = await page.locator('.el-table__body tr').count();
check('?tab=content 首屏即加载数据', rows > 0, `表格 ${rows} 行`);

// 单选组必须渲染成 Element Plus 的按钮组，而不是裸文字
const radioInner = await page.locator('.el-radio-button__inner').count();
check('单选组样式已生效', radioInner > 0, `找到 ${radioInner} 个 .el-radio-button__inner`);
}

/* ---------- 8. 全程无 JS 报错 ---------- */
console.log('[分组] 控制台');
check('无 JS 运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();

console.log(`\n${'='.repeat(56)}`);
console.log(`结果: ${results.length - failed} passed, ${failed} failed, 共 ${results.length} 例`);
process.exit(failed ? 1 : 0);
