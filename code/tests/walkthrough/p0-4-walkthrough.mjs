/**
 * P0-4 移动端全站走查脚本（骨架 · Beta D1）
 *
 * 目的：把「移动端全站走查修复」这件主观的事变成可重复执行的机器判据。
 * 判据 7 条（全部可数、可勾选，与冲刺随笔的走查记录一一对应）：
 *   R1 页面横向溢出        error  文档 scrollWidth 超出视口 ≥2px
 *   R2 元素越出视口        error  元素右边界超视口 / 左边界为负（已排除 fixed、横向滚动容器）
 *   R3 触控目标过小        error  可点元素宽或高 < 32px（移动）/ 24px（桌面）
 *   R4 底部 Tabbar 遮挡    warn   视口内可点元素被固定底栏压住
 *   R5 文本被截断          warn   有直接文本且 overflow 裁切、scrollWidth 溢出
 *   R6 运行时错误          error  pageerror / console error
 *   R7 页面疑似空白        warn   #app 高度 < 200 且文本 < 20 字
 *
 * 双视口：mobile 390×844（P0-4 验收口径）、desktop 1280×900。
 *
 * 用法（见 README.md）：
 *   node tests/walkthrough/p0-4-walkthrough.mjs                     # 走查全站，双视口
 *   node tests/walkthrough/p0-4-walkthrough.mjs --only /,/search    # 只走指定路由
 *   node tests/walkthrough/p0-4-walkthrough.mjs --viewport mobile   # 只走移动端
 *   node tests/walkthrough/p0-4-walkthrough.mjs --token <jwt>       # 带登录态走查（绕过验证码）
 *   node tests/walkthrough/p0-4-walkthrough.mjs --token <jwt> --user '{"id":1,"nickname":"admin","role":1}'   # 连管理台一起走
 *   node tests/walkthrough/p0-4-walkthrough.mjs --self-test         # 离线自证探测器有效
 *
 * 与既有脚本的区别：不硬编码本机浏览器路径与端口（stage-screenshots.mjs 写死
 * C:\Users\Zviolin\...，换台机器就跑不起来）；浏览器按「环境变量 → 常见安装路径」探测，
 * 端口与输出目录全部可传参。
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/* ============================== 规则表（单一来源） ============================== */

/** 7 条判据：id / 名称 / 级别 / 判据说明（发给 H 岗做证据时直接引用） */
const RULES = [
    { id: 'R1', name: '页面横向溢出', level: 'error', desc: '文档 scrollWidth 超出视口 ≥2px（出现左右可拖）' },
    { id: 'R2', name: '元素越出视口', level: 'error', desc: '元素右边界超视口 / 左边界为负（排除 fixed 与横向滚动容器）' },
    { id: 'R3', name: '触控目标过小', level: 'error', desc: '可点元素宽或高 < 32px（移动）/ 24px（桌面）' },
    { id: 'R4', name: '底部 Tabbar 遮挡', level: 'warn', desc: '视口内可点元素被固定底栏压住（滚动到顶部时判定）' },
    { id: 'R5', name: '文本被截断', level: 'warn', desc: '有直接文本且 overflow 裁切、scrollWidth 溢出（无 title 兜底）' },
    { id: 'R6', name: '运行时错误', level: 'error', desc: 'pageerror 或 console.error' },
    { id: 'R7', name: '页面疑似空白', level: 'warn', desc: '#app 高度 < 200 且文本 < 20 字' },
];
const RULE_LEVEL = Object.fromEntries(RULES.map((r) => [r.id, r.level]));

/* ============================== 参数与工具 ============================== */

/** 极简参数解析：--k v / --k=v / --flag */
function parse_args(argv) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (!a.startsWith('--')) { out._.push(a); continue; }
        const body = a.slice(2);
        if (body.includes('=')) {
            const [k, ...rest] = body.split('=');
            out[k] = rest.join('=');
        } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
            out[body] = argv[i + 1];
            i += 1;
        } else {
            out[body] = true;
        }
    }
    return out;
}

/** 解析 --viewports mobile=390x844,desktop=1280x900 */
function parse_viewports(raw) {
    const def = [
        { name: 'mobile', width: 390, height: 844, dpr: 3, mobile: true },
        { name: 'desktop', width: 1280, height: 900, dpr: 1, mobile: false },
    ];
    if (!raw || raw === true) return def;
    const list = String(raw).split(',').map((s) => s.trim()).filter(Boolean);
    const parsed = list.map((s) => {
        const [name, size] = s.split('=');
        const [w, h] = (size || '').split('x').map(Number);
        if (!name || !w || !h) throw new Error(`--viewports 格式应为 name=宽x高，收到：${s}`);
        return { name, width: w, height: h, dpr: w < 600 ? 3 : 1, mobile: w < 600 };
    });
    return parsed.length ? parsed : def;
}

/** 浏览器可执行文件探测：环境变量优先，其次常见安装路径，最后 playwright 自带 */
function find_browser() {
    const conv = (p) => (p ? p.replace(/\\/g, '/') : p);
    const from_env = [process.env.PW_CHROME, process.env.CHROME_PATH, process.env.EDGE_PATH].map(conv).filter(Boolean);
    const win = [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ];
    const posix = [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
    const cands = [...from_env, ...(process.platform === 'win32' ? win : posix)];
    for (const p of cands) {
        try { if (fs.existsSync(p)) return p; } catch { /* 忽略权限异常 */ }
    }
    return null; // 交给 playwright 自带内核（若完整安装）
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * --only 项与路由匹配（容错 Git Bash 的路径改写）
 * Git Bash / MSYS 会把 `/me` 改写成 `D:/.../PortableGit/me`，直接字符串相等会一个都匹配不上；
 * 因此以「尾部等于路由 path」为准，纯 `/` 单独判。
 * @param {string[]} list - --only 拆出的项
 * @param {string} route_path - 路由清单里的 path
 */
function match_only(list, route_path) {
    return list.some((raw) => {
        const it = String(raw).trim();
        if (!it) return false;
        if (route_path === '/') return it === '/' || it.endsWith('/');
        return it === route_path || it.endsWith(route_path);
    });
}

/** 路由 → slug（截图文件名） */
function slugify(s) {
    return s.replace(/^\//, '').replace(/[/:]+/g, '_') || 'home';
}

/* ============================== 页面内探测器 ============================== */

/**
 * 在页面上下文中执行：返回不符合判据的条目（只报 rule + 数据，level 由脚本侧统一补）
 * 注意：此函数会被序列化进浏览器，不能引用外部变量。
 * @param {{min_tap:number, mobile:boolean}} opt
 */
function probe_page(opt) {
    const issues = [];
    // 用 clientWidth/clientHeight 而非 innerWidth：移动仿真下若页面 meta viewport 缺失，
    // innerWidth 会被放大成布局宽（实测 560），越界元素因此永远「贴边合法」而漏报。
    const de = document.documentElement;
    const vw = de.clientWidth;
    const vh = de.clientHeight;

    /** 元素的可读标识 */
    function sel(el) {
        if (!el || el.nodeType !== 1) return '?';
        const tag = el.tagName.toLowerCase();
        if (el.id) return `${tag}#${el.id}`;
        const cls = [...(el.classList || [])].filter((c) => c && !c.startsWith('fade')).slice(0, 2);
        return cls.length ? `${tag}.${cls.join('.')}` : tag;
    }

    /** 可见性：display:none / visibility:hidden / 零尺寸 / opacity:0 一律不算 */
    function visible(el) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    }

    /** 是否处于 fixed 定位链上（弹层、底栏、悬浮按钮不算越界） */
    function under_fixed(el) {
        let n = el;
        while (n && n !== document.documentElement) {
            if (getComputedStyle(n).position === 'fixed') return true;
            n = n.parentElement;
        }
        return false;
    }

    /**
     * 是否处于横向滚动容器内（轮播、横滑卡片不算越界）
     * 到 body 即止：html / body 的默认滚动条不是「设计上的横滑容器」，
     * 否则文档真的横向溢出时会被整体跳过，R2 全漏。
     */
    function in_scroll_x(el) {
        let n = el.parentElement;
        while (n && n !== document.body && n !== document.documentElement) {
            if (/auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
            n = n.parentElement;
        }
        return false;
    }

    /* ---- R1 页面横向溢出 ---- */
    const over = de.scrollWidth - de.clientWidth;
    if (over >= 2) {
        issues.push({ rule: 'R1', selector: 'html', value: over, detail: `文档宽 ${de.scrollWidth} > 视口 ${de.clientWidth}（多 ${over}px）` });
    }

    /* ---- R2 元素越出视口（只报根因：父级不越界的那些） ---- */
    const all = document.querySelectorAll('body *');
    const outside = new Set();
    for (const el of all) {
        if (!(el instanceof HTMLElement)) continue; // 跳过 SVG 子节点，只查其宿主
        if (!visible(el)) continue;
        if (under_fixed(el) || in_scroll_x(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) outside.add(el);
    }
    let r2 = 0;
    for (const el of outside) {
        if (r2 >= 8) break;
        if (el.parentElement && outside.has(el.parentElement)) continue; // 子元素跟随父级，不重复报
        const r = el.getBoundingClientRect();
        r2 += 1;
        issues.push({
            rule: 'R2',
            selector: sel(el),
            value: Math.round(Math.max(r.right - vw, -r.left)),
            detail: `左 ${Math.round(r.left)} / 右 ${Math.round(r.right)}，视口宽 ${vw}`,
        });
    }

    /* ---- R3 触控目标过小 ---- */
    const clickable = document.querySelectorAll('a, button, [role="button"], label[for], summary, input[type="button"], input[type="submit"], .tab, .icircle');
    let r3 = 0;
    for (const el of clickable) {
        if (r3 >= 12) break;
        if (!(el instanceof HTMLElement) || !visible(el)) continue;
        if (under_fixed(el) && el.closest('.tabbar')) continue; // 底栏 Tab 由 R4 单独判
        const r = el.getBoundingClientRect();
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        if (w < opt.min_tap || h < opt.min_tap) {
            r3 += 1;
            issues.push({ rule: 'R3', selector: sel(el), value: `${w}×${h}`, detail: `可点区域 ${w}×${h}，阈值 ${opt.min_tap}` });
        }
    }

    /* ---- R4 底部 Tabbar 遮挡（仅移动端） ---- */
    const bar = document.querySelector('.tabbar');
    if (opt.mobile && bar && getComputedStyle(bar).display !== 'none') {
        const bar_r = bar.getBoundingClientRect();
        let r4 = 0;
        for (const el of clickable) {
            if (r4 >= 5) break;
            if (!(el instanceof HTMLElement) || !visible(el)) continue;
            if (bar.contains(el)) continue;
            const r = el.getBoundingClientRect();
            // 与固定底栏矩形相交即视为被压住（不用视口高判定：移动仿真下 fixed 相对布局视口，
            // 视口高会被缩放影响，相交判断在真实站点与仿真下都成立）
            if (r.bottom > bar_r.top + 1 && r.top < bar_r.bottom) {
                r4 += 1;
                issues.push({
                    rule: 'R4',
                    selector: sel(el),
                    value: Math.round(r.bottom - bar_r.top),
                    detail: `元素 ${Math.round(r.top)}~${Math.round(r.bottom)} 与底栏 ${Math.round(bar_r.top)}~${Math.round(bar_r.bottom)} 重叠`,
                });
            }
        }
    }

    /* ---- R5 文本被截断 ---- */
    let r5 = 0;
    for (const el of all) {
        if (r5 >= 6) break;
        if (!(el instanceof HTMLElement) || !visible(el)) continue;
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const cs = getComputedStyle(el);
        if (!/hidden|clip/.test(cs.overflowX)) continue;
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && !el.getAttribute('title')) {
            r5 += 1;
            issues.push({
                rule: 'R5',
                selector: sel(el),
                value: el.scrollWidth - el.clientWidth,
                detail: `内容宽 ${el.scrollWidth} > 容器 ${el.clientWidth}（溢出 ${el.scrollWidth - el.clientWidth}px，无 title 兜底）`,
            });
        }
    }

    /* ---- R7 页面疑似空白 ---- */
    const app = document.querySelector('#app') || document.body;
    const text = (app.innerText || '').trim();
    if (app.getBoundingClientRect().height < 200 && text.length < 20) {
        issues.push({ rule: 'R7', selector: '#app', value: text.length, detail: `高度 ${Math.round(app.getBoundingClientRect().height)}px，可见文本 ${text.length} 字` });
    }

    return issues;
}

/* ============================== 单页走查 ============================== */

/**
 * 走查一个路由 × 一个视口
 * @param {import('playwright-core').Browser} browser
 * @param {{base:string, viewport:Object, route:Object, token?:string, screens?:string, timeout:number, headed?:boolean}} o
 */
async function check_route(browser, o) {
    const { base, viewport, route, token, screens, timeout } = o;
    const ctx = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: viewport.dpr,
        isMobile: viewport.mobile,
        hasTouch: viewport.mobile,
        locale: 'zh-CN',
    });
    if (token) {
        await ctx.addInitScript((t) => {
            localStorage.setItem('fk_token', t);
        }, token);
    }
    if (o.user) {
        // 管理台（meta.admin）除 token 外还要求 fk_user.role === 1，只给 token 会被踢回首页
        await ctx.addInitScript((u) => {
            try {
                const parsed = JSON.parse(u);
                localStorage.setItem('fk_user', JSON.stringify(parsed));
            } catch { /* 传了非法 JSON 就忽略，走查降级为未登录 */ }
        }, o.user);
    }
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const t = m.text();
        // 已知识别噪声：后端未起时的网络报错由 status 单独表达，避免淹没真实错误
        if (/Failed to load resource|net::ERR_|favicon/i.test(t)) return;
        errors.push(`console: ${t}`);
    });

    const target = base.replace(/\/$/, '') + route.path;
    const rec = {
        name: route.name,
        path: route.path,
        viewport: viewport.name,
        url: target,
        final_url: '',
        status: 'ok', // ok / skipped / fail
        issues: [],
        errors: [],
        screenshot: null,
    };

    try {
        await page.goto(target, { waitUntil: 'load', timeout });
        // 等路由懒加载 + 进场动画稳定（fade-up 0.4s）
        await sleep(900);
        rec.final_url = page.url();

        // 路径不一致即视为被守卫重定向：必须识别出来，否则会拿「首页的 HTML」去跑管理台页码的判据，
        // 产出看起来通过、实际什么都没查的假结果。
        const norm = (p) => (p.replace(/\/$/, '') || '/');
        const want = norm(new URL(target).pathname);
        const got = norm(new URL(rec.final_url).pathname);
        if (rec.final_url && got !== want) {
            const to_login = got === '/login';
            if (to_login && route.auth) {
                rec.status = 'skipped';
                rec.issues.push({ rule: 'AUTH', level: 'info', selector: 'router', value: null, detail: '未登录被守卫重定向到 /login，本次跳过（用 --token 覆盖）' });
            } else if (to_login) {
                rec.status = 'fail';
                rec.issues.push({ rule: 'AUTH', level: 'error', selector: 'router', value: null, detail: '公开页被重定向到 /login，守卫 meta.auth 配错' });
            } else {
                rec.status = 'skipped';
                rec.issues.push({
                    rule: 'REDIRECT',
                    level: 'info',
                    selector: 'router',
                    value: null,
                    detail: `落到 ${got} 而非 ${want}（多为权限不足：/admin 需 fk_user.role=1，用 --user 注入）；本次不计入判据`,
                });
            }
        }

        if (rec.status === 'ok') {
            const found = await page.evaluate(probe_page, { min_tap: viewport.mobile ? 32 : 24, mobile: viewport.mobile });
            rec.issues.push(...found.map((it) => ({ ...it, level: RULE_LEVEL[it.rule] || 'warn' })));
        }

        if (screens && rec.status === 'ok') {
            fs.mkdirSync(screens, { recursive: true });
            const file = path.join(screens, `${viewport.name}__${slugify(route.path)}.png`);
            await page.screenshot({ path: file, fullPage: false });
            rec.screenshot = path.relative(process.cwd(), file).replace(/\\/g, '/');
        }
    } catch (e) {
        rec.status = 'fail';
        rec.issues.push({ rule: 'NAV', level: 'error', selector: '-', value: null, detail: `打开失败：${e.message.split('\n')[0]}` });
    }

    for (const msg of errors.slice(0, 5)) {
        rec.issues.push({ rule: 'R6', level: 'error', selector: 'console', value: null, detail: msg });
    }
    if (errors.length > 5) {
        rec.issues.push({ rule: 'R6', level: 'error', selector: 'console', value: null, detail: `另有 ${errors.length - 5} 条运行时错误未列出` });
    }
    if (rec.status === 'ok' && rec.issues.some((i) => i.level === 'error')) rec.status = 'fail';

    await ctx.close();
    return rec;
}

/* ============================== 报告 ============================== */

function summarize(results) {
    const by_vp = {};
    for (const r of results) {
        const k = r.viewport;
        by_vp[k] = by_vp[k] || { pages: 0, ok: 0, fail: 0, skipped: 0, error: 0, warn: 0 };
        by_vp[k].pages += 1;
        by_vp[k][r.status] = (by_vp[k][r.status] || 0) + 1;
        by_vp[k].error += r.issues.filter((i) => i.level === 'error').length;
        by_vp[k].warn += r.issues.filter((i) => i.level === 'warn').length;
    }
    const by_rule = {};
    for (const r of results) {
        for (const i of r.issues) {
            if (['AUTH', 'NAV', 'REDIRECT'].includes(i.rule)) continue;
            by_rule[i.rule] = (by_rule[i.rule] || 0) + 1;
        }
    }
    return { by_vp, by_rule };
}

function to_markdown(report) {
    const { meta, results, summary } = report;
    const L = [];
    L.push('# P0-4 全站走查报告');
    L.push('');
    L.push(`- 生成时间：${meta.time}`);
    L.push(`- 目标站点：${meta.base}`);
    L.push(`- 视口：${meta.viewports.map((v) => `${v.name} ${v.width}×${v.height}`).join('、')}`);
    L.push(`- 路由数：${meta.route_count}；执行组合：${results.length}（路由 × 视口）`);
    L.push('');
    L.push('## 一、总览');
    L.push('');
    L.push('| 视口 | 页面 | 通过 | 失败 | 跳过 | error | warn |');
    L.push('| -- | -- | -- | -- | -- | -- | -- |');
    for (const [vp, s] of Object.entries(summary.by_vp)) {
        L.push(`| ${vp} | ${s.pages} | ${s.ok} | ${s.fail} | ${s.skipped} | ${s.error} | ${s.warn} |`);
    }
    L.push('');
    L.push('## 二、判据命中');
    L.push('');
    L.push('| 判据 | 名称 | 级别 | 命中 |');
    L.push('| -- | -- | -- | -- |');
    for (const r of RULES) {
        L.push(`| ${r.id} | ${r.name} | ${r.level} | ${summary.by_rule[r.id] || 0} |`);
    }
    L.push('');
    L.push('## 三、逐页明细');
    L.push('');
    L.push('| 页面 | 路由 | 视口 | 结果 | 首条问题 |');
    L.push('| -- | -- | -- | -- | -- |');
    for (const r of results) {
        const first = r.issues.find((i) => i.level === 'error') || r.issues[0];
        const cell = first ? `\`${first.rule}\` ${first.selector} ${first.value ?? ''} — ${first.detail}` : '—';
        L.push(`| ${r.name} | \`${r.path}\` | ${r.viewport} | ${r.status === 'ok' ? '通过' : r.status === 'skipped' ? '跳过' : '**失败**'} | ${cell.replace(/\|/g, '\\|')} |`);
    }
    L.push('');
    L.push('## 四、全部问题清单（按页面）');
    L.push('');
    for (const r of results) {
        const real = r.issues.filter((i) => i.level !== 'info');
        if (!real.length) continue;
        L.push(`### ${r.name}（\`${r.path}\` · ${r.viewport}）`);
        for (const i of real) {
            L.push(`- [${i.level}] \`${i.rule}\` ${i.selector}${i.value !== null ? ` = ${i.value}` : ''} — ${i.detail}`);
        }
        L.push('');
    }
    L.push('---');
    L.push('');
    L.push('判据口径与修复记录写法见 `tests/walkthrough/README.md`；D3—D6 每轮修复后重跑本脚本，把上表「失败」数写进当日走查记录。');
    return L.join('\n');
}

/* ============================== self-test（离线自证） ============================== */

/**
 * 无需后端即可证明探测器有效：三张内置页面，分别应「零问题 / 命中 R1+R2 / 命中 R3」。
 * 没有这一步，脚本骨架只是「看起来能跑」，无法向验收岗证明判据真的在判。
 */
async function self_test(browser) {
    const fixtures = {
        clean: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;font:14px/1.6 sans-serif}#app{padding:16px}
            .card{background:#f6f1e7;border-radius:12px;padding:16px;margin-bottom:12px}
            button{min-width:88px;min-height:36px;padding:8px 16px;border:1px solid #cbb894;background:#fff;border-radius:10px}</style>
            </head><body><div id="app">
            <div class="card"><h1>正常页面</h1><p>所有块都在 390 视口内，按钮 88×36 达标。</p>
            <button type="button">提交</button></div><div class="card">第二张卡</div></div></body></html>`,
        overflow: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;font:14px/1.6 sans-serif}#app{padding:16px}
            .wide{width:520px;background:#ffe;padding:12px}</style>
            </head><body><div id="app"><h1>越界页</h1>
            <div class="wide">这个块宽 520px，超出 390 视口</div></div></body></html>`,
        smalltap: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;font:14px/1.6 sans-serif}#app{padding:16px}
            .tiny{padding:0;width:18px;height:18px;border:0;background:#eee}</style>
            </head><body><div id="app"><h1>小触控页</h1><p>下面按钮只有 18×18。</p>
            <button class="tiny" type="button">×</button></div></body></html>`,
        blocked: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;font:14px/1.6 sans-serif}#app{padding:16px}
            .tabbar{position:fixed;left:0;right:0;bottom:0;height:60px;background:#fff}
            .fab{position:fixed;right:16px;bottom:8px;width:96px;height:40px;border:0;background:#f6f1e7}</style>
            </head><body><div id="app"><h1>底栏遮挡页</h1><p>右下角按钮压在固定底栏上。</p></div>
            <div class="tabbar"></div><button class="fab" type="button">客服</button></body></html>`,
    };

    const cases = [
        { key: 'clean', expect: [], forbid: ['R1', 'R2', 'R3', 'R7'] },
        { key: 'overflow', expect: ['R1', 'R2'], forbid: [] },
        { key: 'smalltap', expect: ['R3'], forbid: ['R1', 'R2'] },
        { key: 'blocked', expect: ['R4'], forbid: ['R1', 'R7'] },
    ];

    const rows = [];
    let failed = 0;
    for (const c of cases) {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(fixtures[c.key]), { waitUntil: 'load' });
        const found = await page.evaluate(probe_page, { min_tap: 32, mobile: true });
        const hits = [...new Set(found.map((f) => f.rule))];
        const miss = c.expect.filter((r) => !hits.includes(r));
        const bad = c.forbid.filter((r) => hits.includes(r));
        const ok = miss.length === 0 && bad.length === 0;
        if (!ok) failed += 1;
        rows.push(`${ok ? 'PASS' : 'FAIL'} ${c.key.padEnd(9)} 命中 [${hits.join(',') || '-'}]${miss.length ? ` 漏报 ${miss.join(',')}` : ''}${bad.length ? ` 误报 ${bad.join(',')}` : ''}`);
        await ctx.close();
    }
    console.log('== P0-4 走查探测器 self-test ==');
    console.log(rows.join('\n'));
    const n = cases.length;
    console.log(failed === 0
        ? `\n${n}/${n} 通过：探测器可用（R1 溢出 / R2 越界 / R3 小触控 / R4 底栏遮挡均可检出，正常页无误报）`
        : `\n${n - failed}/${n} 通过：探测器需修正`);
    return failed === 0 ? 0 : 1;
}

/* ============================== 主流程 ============================== */

async function main() {
    const args = parse_args(process.argv.slice(2));
    const base = String(args.base || 'http://localhost:8095');
    const viewports = parse_viewports(args.viewports || args.viewport);
    const out_dir = path.resolve(process.cwd(), String(args.out || 'walkthrough-out'));
    const timeout = Number(args.timeout || 30000);
    const routes_file = path.resolve(process.cwd(), String(args.routes || path.join(HERE, 'routes.p0-4.json')));
    const browser_path = find_browser();

    const launch = async () => {
        const opt = { headless: !args.headed, args: ['--no-sandbox'] };
        if (browser_path) opt.executablePath = browser_path;
        try {
            return await chromium.launch(opt);
        } catch (e) {
            throw new Error(
                `无法启动浏览器：${e.message.split('\n')[0]}\n`
                + '处理办法：① 装 Chrome 或 Edge；② 或用环境变量指定 PW_CHROME=<chrome.exe 路径>；'
                + '③ 或在 code/tests 下执行 npm i 让 playwright 自带内核生效。'
            );
        }
    };

    if (args['self-test']) {
        const b = await launch();
        const code = await self_test(b);
        await b.close();
        process.exit(code);
    }

    const spec = JSON.parse(fs.readFileSync(routes_file, 'utf8'));
    let routes = spec.routes;
    if (args.only) {
        const want = String(args.only).split(',').map((s) => s.trim()).filter(Boolean);
        routes = routes.filter((r) => match_only(want, r.path));
        if (!routes.length) throw new Error(`--only 未匹配到路由：${args.only}`);
    }

    const browser = await launch();
    const screens = args.screens ? path.join(out_dir, 'screens') : null;
    const results = [];

    // 先展开「路由 × 视口」组合，desktop_only 的页面不进移动端 —— 进度分母才与真实执行数一致
    const combos = [];
    for (const viewport of viewports) {
        for (const route of routes) {
            if (route.desktop_only && viewport.mobile) continue;
            combos.push({ viewport, route });
        }
    }
    const total = combos.length;
    let done = 0;

    console.log(`P0-4 走查：${routes.length} 条路由 × ${viewports.length} 视口 = ${total} 次，目标 ${base}`);
    console.log(`浏览器：${browser_path || 'playwright 自带 chromium'}`);
    for (const { viewport, route } of combos) {
        done += 1;
        const rec = await check_route(browser, { base, viewport, route, token: args.token, user: args.user, screens, timeout });
        results.push(rec);
        const mark = rec.status === 'ok' ? 'ok  ' : rec.status === 'skipped' ? 'skip' : 'FAIL';
        const errs = rec.issues.filter((i) => i.level === 'error').length;
        console.log(`  [${String(done).padStart(3)}/${total}] ${mark} ${viewport.name.padEnd(7)} ${route.path}${errs ? `  (${errs} error)` : ''}`);
    }
    await browser.close();

    const report = {
        meta: {
            time: new Date().toISOString().replace('T', ' ').slice(0, 19),
            base,
            viewports,
            route_count: routes.length,
            browser: browser_path || 'bundled',
        },
        summary: summarize(results),
        results,
    };

    fs.mkdirSync(out_dir, { recursive: true });
    const json_file = path.join(out_dir, 'walkthrough-report.json');
    const md_file = path.join(out_dir, 'walkthrough-report.md');
    fs.writeFileSync(json_file, JSON.stringify(report, null, 2), 'utf8');
    fs.writeFileSync(md_file, to_markdown(report), 'utf8');

    const s = report.summary.by_vp;
    console.log('\n== 汇总 ==');
    for (const [vp, v] of Object.entries(s)) console.log(`  ${vp}: 通过 ${v.ok} / 失败 ${v.fail} / 跳过 ${v.skipped}，error ${v.error}，warn ${v.warn}`);
    console.log(`\n报告：${path.relative(process.cwd(), md_file)}`);
    console.log(`原始数据：${path.relative(process.cwd(), json_file)}`);

    const has_fail = results.some((r) => r.status === 'fail');
    process.exit(has_fail ? 1 : 0);
}

main().catch((e) => {
    console.error('走查中止：', e.message);
    process.exit(2);
});
