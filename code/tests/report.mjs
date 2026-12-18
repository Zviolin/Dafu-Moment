/**
 * 统一测试报告生成器（report.mjs）
 *
 * 汇总所有测试层的结果，产出三份文件：
 *   - report/report.json   机器可读（CI / 看板 / 简历数据）
 *   - report/report.html   自包含 HTML 报告（概览卡片 + 分层明细 + 失败清单 + 截图墙）
 *   - report/SUMMARY.md    一页纸总结（真实数字：总数 / 通过 / 失败 / 耗时 / 发现的 bug）
 *
 * 数据来源：
 *   1. 单元层（本脚本直接执行，离线、不依赖服务）
 *        - Go 后端：go test -json ./...            → 按包/用例统计
 *        - Node 回退版：node --test --test-reporter=tap test/ → TAP 解析
 *        - 前端纯工具：vitest run --reporter=json  → JSON 解析
 *   2. 集成/UI 层（读取 report/results/*.json，由各脚本运行时写入）
 *        - api-negative / concurrency / ui-smoke
 *        - 既有脚本日志：full-smoke / api-integration / e2e-verify / rounds-10（若存在 report/logs/*.log 或 results/*.json）
 *
 * 用法：
 *   node report.mjs              # 跑单元层 + 汇总已有结果
 *   node report.mjs --no-unit    # 只汇总已有结果，不重跑单元测试
 *   GO=/path/to/go node report.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CODE_DIR = path.resolve(HERE, '..');
const REPORT_DIR = path.join(HERE, 'report');
const RESULTS_DIR = path.join(REPORT_DIR, 'results');
const LOGS_DIR = path.join(REPORT_DIR, 'logs');
const SHOTS_DIR = path.join(REPORT_DIR, 'screenshots');
const NO_UNIT = process.argv.includes('--no-unit');

fs.mkdirSync(RESULTS_DIR, { recursive: true });
fs.mkdirSync(LOGS_DIR, { recursive: true });

/** 定位 Go 可执行文件（PATH 没有时回退本机已知路径） */
function find_go() {
    if (process.env.GO && fs.existsSync(process.env.GO)) return process.env.GO;
    const candidates = [
        'D:/Apps/Codes/Golang/go/bin/go.exe',
        'C:/Program Files/Go/bin/go.exe',
        'C:/Go/bin/go.exe',
    ];
    for (const c of candidates) if (fs.existsSync(c)) return c;
    return 'go';
}

/** 统一套件结构：{ key, title, layer, pass, fail, skip, duration_ms, cases:[{id,desc,ok,msg,group,priority}] } */
const suites = [];

/* ════════════════════ 1. 单元层执行 ════════════════════ */

/** Go 后端单元测试：go test -json ./... */
function run_go_unit() {
    const go = find_go();
    const t0 = Date.now();
    const r = spawnSync(go, ['test', '-count=1', '-json', './...'], { cwd: path.join(CODE_DIR, 'go-backend'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000 });
    const cases = [];
    const pkgPass = new Map();
    const out = (r.stdout || '') + '\n' + (r.stderr || '');
    for (const line of out.split(/\r?\n/)) {
        if (!line.startsWith('{')) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.Action === 'pass' || ev.Action === 'fail') {
            if (ev.Test) {
                cases.push({ id: `${ev.Package.replace(/^.*\//, '')}/${ev.Test}`, desc: ev.Test, ok: ev.Action === 'pass', msg: ev.Action === 'fail' ? 'go test failed' : '', group: ev.Package.replace(/^.*\/(internal\/[^/]+(\/[^/]+)?).*$/, '$1'), priority: 'P1' });
            } else {
                pkgPass.set(ev.Package, ev.Action === 'pass');
            }
        }
    }
    // 有包级失败但无用例级失败（编译失败等）时，补一条失败用例
    for (const [pkg, ok] of pkgPass) {
        if (!ok && !cases.some((c) => c.group && pkg.endsWith(c.group))) {
            cases.push({ id: `${pkg.replace(/^.*\//, '')}/build`, desc: `${pkg} 编译/运行失败`, ok: false, msg: (r.stderr || '').slice(0, 300), group: pkg, priority: 'P0' });
        }
    }
    const pass = cases.filter((c) => c.ok).length;
    const fail = cases.length - pass;
    suites.push({ key: 'go-unit', title: 'Go 后端单元测试（go test）', layer: '单元', pass, fail, skip: 0, duration_ms: Date.now() - t0, cases, raw_cmd: `${go} test -count=1 -json ./...` });
    if (r.status !== 0 && fail === 0) {
        suites.push({ key: 'go-unit-error', title: 'Go 后端单元测试执行异常', layer: '单元', pass: 0, fail: 1, skip: 0, duration_ms: 0, cases: [{ id: 'go/build', desc: 'go test 执行失败', ok: false, msg: (r.stderr || r.stdout || '').slice(0, 400), group: 'go', priority: 'P0' }] });
    }
}

/** Node 回退版单元测试：node --test --test-reporter=tap test/ */
function run_node_unit() {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'test/'], { cwd: path.join(CODE_DIR, 'backend'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120000 });
    const cases = [];
    for (const line of (r.stdout || '').split(/\r?\n/)) {
        const m = line.match(/^(ok|not ok) \d+ - (.+)$/);
        if (!m) continue;
        cases.push({ id: `node-${cases.length + 1}`, desc: m[2].trim(), ok: m[1] === 'ok', msg: m[1] === 'ok' ? '' : 'node --test failed', group: 'Node 回退版', priority: 'P1' });
    }
    if (cases.length === 0) {
        cases.push({ id: 'node/build', desc: 'Node 单元测试未产出 TAP 结果', ok: false, msg: (r.stderr || r.stdout || '').slice(0, 300), group: 'Node 回退版', priority: 'P0' });
    }
    const pass = cases.filter((c) => c.ok).length;
    suites.push({ key: 'node-unit', title: 'Node 回退版单元测试（node --test）', layer: '单元', pass, fail: cases.length - pass, skip: 0, duration_ms: Date.now() - t0, cases, raw_cmd: 'node --test --test-reporter=tap test/' });
}

/** 前端纯工具单元测试：vitest run --reporter=json */
function run_fe_unit() {
    const t0 = Date.now();
    const out_file = path.join(RESULTS_DIR, 'frontend-unit.vitest.json');
    try { fs.rmSync(out_file, { force: true }); } catch { /* 忽略 */ }
    const vitest_bin = path.join(HERE, 'node_modules', 'vitest', 'vitest.mjs');
    const r = spawnSync(process.execPath, [vitest_bin, 'run', '--reporter=json', `--outputFile=${out_file}`], { cwd: HERE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 180000 });
    const cases = [];
    if (fs.existsSync(out_file)) {
        try {
            const j = JSON.parse(fs.readFileSync(out_file, 'utf8'));
            for (const tf of j.testResults || []) {
                const file = path.basename(tf.name || '');
                for (const a of tf.assertionResults || []) {
                    cases.push({
                        id: `${file.replace(/\.test\.js$/, '')} › ${a.title}`,
                        desc: a.fullName || a.title,
                        ok: a.status === 'passed',
                        msg: a.status === 'passed' ? '' : (a.failureMessages || []).join(' ').slice(0, 300),
                        group: file, priority: 'P1',
                    });
                }
            }
        } catch (e) {
            cases.push({ id: 'vitest/parse', desc: 'vitest JSON 解析失败', ok: false, msg: String(e.message), group: 'vitest', priority: 'P0' });
        }
    } else {
        cases.push({ id: 'vitest/run', desc: 'vitest 未产出结果', ok: false, msg: (r.stderr || r.stdout || '').slice(0, 300), group: 'vitest', priority: 'P0' });
    }
    const pass = cases.filter((c) => c.ok).length;
    suites.push({ key: 'frontend-unit', title: '前端纯工具单元测试（vitest）', layer: '单元', pass, fail: cases.length - pass, skip: 0, duration_ms: Date.now() - t0, cases, raw_cmd: 'vitest run' });
}

/* ════════════════════ 2. 读取服务层结果 ════════════════════ */

/** 读取 report/results/<key>.json（新套件直接写出） */
function read_result(key, title, layer) {
    const f = path.join(RESULTS_DIR, `${key}.json`);
    if (!fs.existsSync(f)) return false;
    try {
        const j = JSON.parse(fs.readFileSync(f, 'utf8'));
        suites.push({
            key, title: j.title || title, layer: j.layer || layer,
            pass: j.pass || 0, fail: j.fail || 0, skip: j.skip || 0,
            duration_ms: j.duration_ms || 0, cases: j.cases || [],
            started_at: j.started_at || '', base: j.base || '',
        });
        return true;
    } catch (e) {
        suites.push({ key, title, layer, pass: 0, fail: 1, skip: 0, duration_ms: 0, cases: [{ id: `${key}/parse`, desc: `${key}.json 解析失败`, ok: false, msg: String(e.message), group: key, priority: 'P0' }] });
        return true;
    }
}

/** 解析既有脚本日志（full-smoke / api-integration / e2e-verify / rounds-10 / verify-consolidation） */
function parse_legacy(key, title, layer) {
    const log = path.join(LOGS_DIR, `${key}.log`);
    if (!fs.existsSync(log)) return false;
    const text = fs.readFileSync(log, 'utf8');
    const cases = [];
    let pass = 0, fail = 0, skip = 0;

    if (key === 'rounds-10') {
        // 十轮验收： [PASS] R1-01 ... / 汇总行「通过 X / 失败 Y」
        for (const line of text.split(/\r?\n/)) {
            const m = line.match(/^\s*\[(PASS|FAIL|SKIP)\]\s*(\S+)\s*(.*)$/);
            if (!m) continue;
            cases.push({ id: m[2], desc: m[3].trim().slice(0, 120), ok: m[1] === 'PASS', msg: m[1] === 'PASS' ? '' : `见 report/logs/${key}.log`, group: 'rounds-10', priority: 'P1' });
        }
        const m = text.match(/通过\s*(\d+)\s*\/\s*失败\s*(\d+)/);
        if (m) { pass = Number(m[1]); fail = Number(m[2]); }
    } else if (key === 'full-smoke') {
        // 全量冒烟： [PASS] xxx / 汇总行「总计 N 项：通过 X / 失败 Y / 跳过 Z」
        for (const line of text.split(/\r?\n/)) {
            const m = line.match(/^\s*\[(PASS|FAIL|SKIP)\]\s*(.+)$/);
            if (!m) continue;
            const ok = m[1] === 'PASS';
            if (m[1] === 'SKIP') skip++;
            cases.push({ id: `smoke-${cases.length + 1}`, desc: m[2].trim().slice(0, 120), ok, msg: ok ? '' : `见 report/logs/${key}.log`, group: 'full-smoke', priority: 'P1' });
        }
        const m = text.match(/总计\s*(\d+)\s*项：通过\s*(\d+)\s*\/\s*失败\s*(\d+)\s*\/\s*跳过\s*(\d+)/);
        if (m) { pass = Number(m[2]); fail = Number(m[3]); skip = Number(m[4]); }
    } else {
        // api-integration / e2e-verify / verify-consolidation： [PASS] ID 描述 + 汇总「结果: X passed, Y failed, 共 Z 例」
        for (const line of text.split(/\r?\n/)) {
            const m = line.match(/^\s*\[(PASS|FAIL)\]\s*(\S+)\s*(.*)$/);
            if (!m) continue;
            cases.push({ id: m[2], desc: m[3].trim().slice(0, 120), ok: m[1] === 'PASS', msg: m[1] === 'PASS' ? '' : `见 report/logs/${key}.log`, group: key, priority: 'P1' });
        }
        const m = text.match(/结果[:：]\s*(\d+)\s*passed,\s*(\d+)\s*failed/);
        if (m) { pass = Number(m[1]); fail = Number(m[2]); }
    }
    // 汇总行缺失时按用例明细回算
    if (pass + fail + skip === 0 && cases.length > 0) {
        pass = cases.filter((c) => c.ok).length;
        fail = cases.length - pass;
    }
    if (cases.length === 0 && pass + fail + skip === 0) return false;
    suites.push({ key, title, layer, pass, fail, skip, duration_ms: 0, cases });
    return true;
}

/* ════════════════════ 3. 执行 ════════════════════ */
if (!NO_UNIT) {
    console.log('▶ 执行单元层：Go / Node / 前端 vitest ...');
    run_go_unit();
    run_node_unit();
    run_fe_unit();
    for (const s of suites) console.log(`  - ${s.title}: ${s.pass} passed, ${s.fail} failed (${s.duration_ms}ms)`);
} else {
    // --no-unit 时仍尝试读取上次单元结果快照（report/results/unit-*.json）
    for (const [k, t] of [['unit-go', 'Go 后端单元测试（go test）'], ['unit-node', 'Node 回退版单元测试（node --test）'], ['unit-fe', '前端纯工具单元测试（vitest）']]) read_result(k, t, '单元');
}

// 若本次跑了单元层，同时把快照写入 results/unit-*.json 便于 --no-unit 复用
if (!NO_UNIT) {
    const map = { 'go-unit': 'unit-go', 'node-unit': 'unit-node', 'frontend-unit': 'unit-fe' };
    for (const s of suites) {
        if (map[s.key]) fs.writeFileSync(path.join(RESULTS_DIR, `${map[s.key]}.json`), JSON.stringify({ key: map[s.key], title: s.title, layer: s.layer, pass: s.pass, fail: s.fail, skip: 0, duration_ms: s.duration_ms, cases: s.cases }, null, 2), 'utf8');
    }
}

console.log('▶ 汇总服务层结果 ...');
read_result('api-negative', '接口异常路径与安全（负向集成）', 'API');
read_result('concurrency', '并发 / 幂等 / 余额一致性', 'API');
read_result('ui-smoke', 'Playwright UI 冒烟（桌面 + 移动 + 平板）', 'UI');
parse_legacy('full-smoke', '全量接口冒烟（full-smoke，125 项）', 'API');
parse_legacy('api-integration', '业务闭环集成（api-integration）', 'API');
parse_legacy('e2e-verify', '端到端验收（e2e-verify，三视口）', 'UI');
parse_legacy('rounds-10', '十轮全量验收（rounds-10）', '验收');
parse_legacy('verify-consolidation', '合并页/我的页定点回归（verify-consolidation）', 'UI');

/* ════════════════════ 4. 产出 ════════════════════ */
const totals = suites.reduce((a, s) => { a.pass += s.pass; a.fail += s.fail; a.skip += s.skip; a.total += s.pass + s.fail + s.skip; return a; }, { pass: 0, fail: 0, skip: 0, total: 0 });
const now = new Date();
const now_local = now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });

// 已知缺陷（来自本次测试暴露并已修复的 bug；详见 report/bugs-found.md）
let bugs = [];
try {
    const bf = path.join(REPORT_DIR, 'bugs-found.json');
    if (fs.existsSync(bf)) bugs = JSON.parse(fs.readFileSync(bf, 'utf8'));
} catch { /* 忽略 */ }

const report = {
    generated_at: now.toISOString(),
    generated_at_local: now_local,
    base: process.env.LB_BASE || 'http://localhost:8095',
    totals,
    layers: suites.map((s) => ({ key: s.key, title: s.title, layer: s.layer, pass: s.pass, fail: s.fail, skip: s.skip, duration_ms: s.duration_ms || 0 })),
    suites,
    bugs,
};
fs.writeFileSync(path.join(REPORT_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

/* ---------- SUMMARY.md ---------- */
const md = [];
md.push('# 大福食刻 · 自动化测试报告（SUMMARY）', '');
md.push(`- 生成时间：${now_local}（Asia/Shanghai）`);
md.push(`- 被测环境：${report.base}（Docker Compose 六容器：mysql / redis / minio / matting / backend(Go) / frontend）`);
md.push(`- 结论：**共 ${totals.total} 条用例，通过 ${totals.pass}，失败 ${totals.fail}，跳过 ${totals.skip}**`);
md.push('');
md.push('## 一、分层结果', '');
md.push('| 层 | 套件 | 通过 | 失败 | 跳过 | 耗时 |');
md.push('|--|--|--:|--:|--:|--:|');
for (const s of suites) {
    md.push(`| ${s.layer} | ${s.title} | ${s.pass} | ${s.fail} | ${s.skip} | ${s.duration_ms ? (s.duration_ms / 1000).toFixed(1) + 's' : '—'} |`);
}
md.push(`| **合计** | | **${totals.pass}** | **${totals.fail}** | **${totals.skip}** | |`, '');
const failed = suites.flatMap((s) => s.cases.filter((c) => !c.ok).map((c) => ({ suite: s.title, ...c })));
md.push('## 二、失败清单', '');
if (failed.length === 0) md.push('无失败用例。');
else {
    md.push('| 套件 | 用例 | 描述 | 原因 |', '|--|--|--|--|');
    for (const f of failed) md.push(`| ${f.suite} | ${f.id} | ${String(f.desc).replace(/\|/g, '\\|')} | ${String(f.msg || '').replace(/\|/g, '\\|').slice(0, 160)} |`);
}
md.push('');
md.push('## 三、本次测试发现并修复的缺陷', '');
if (bugs.length === 0) md.push('无记录（见 report/bugs-found.md）。');
else {
    md.push('| # | 缺陷 | 位置 | 影响 | 修复 | 回归用例 |', '|--|--|--|--|--|--|');
    bugs.forEach((b, i) => md.push(`| ${i + 1} | ${b.title} | ${b.location} | ${b.impact} | ${b.fix} | ${b.regression} |`));
}
md.push('');
md.push('## 四、覆盖率说明（诚实边界）', '');
md.push('- 单元层：Go 纯函数/工具包（response / dfa / imagehash / secretbox / config / model / handler helper / service 纯函数）；前端 utils（format / filter-groups / pet-face / storage / asset-base / page-cache）；Node 回退版 27 条基线。');
md.push('- 接口层：全量冒烟 125 条（含临时账号清理自检）、业务闭环 37 条；负向 46 条（401/403/404/409/422 + SQL 注入 / XSS / 上传校验 / 敏感信息泄露 + 福大 SSO/负责人/管理端写操作/平台模型，202 条路由全部被覆盖）、并发 12 条（12 并发：签到/领任务/打卡/点评/喂食/点赞/收藏/关注/评论/分组）；正向由 full-smoke 125 + api-integration 37 覆盖。');
md.push('- UI 层：Playwright 10 条主流程（首页/真实登录/搜索/地图/详情/社区/我的+宠物+AI/管理后台/移动 390/平板 768），失败自动截图 + trace。');
md.push('- 未覆盖：真实 LLM 供应商调用（无 Key，走降级规则验证）；安卓真机原生壳（模拟原生桥验证）；AI 图片抠图质量（仅接口连通）。');
md.push('');
fs.writeFileSync(path.join(REPORT_DIR, 'SUMMARY.md'), md.join('\n'), 'utf8');

/* ---------- report.html ---------- */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const layer_color = { '单元': '#3b82f6', 'API': '#f59e0b', 'UI': '#10b981', '验收': '#8b5cf6' };
const shots = fs.existsSync(SHOTS_DIR) ? fs.readdirSync(SHOTS_DIR).filter((f) => f.endsWith('.png')).sort() : [];
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>大福食刻 · 自动化测试报告</title>
<style>
:root{--bg:#f7f5f0;--card:#fff;--ink:#2b2318;--ink2:#6b5f4e;--line:#e6dfd2;--brand:#c98a1e;--ok:#15803d;--bad:#b91c1c;--warn:#b45309}
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--ink);line-height:1.55}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 60px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:34px 0 12px;padding-left:10px;border-left:4px solid var(--brand)}
.sub{color:var(--ink2);font-size:13px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:18px 0 6px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;box-shadow:0 2px 10px rgba(140,110,60,.06)}
.card .k{font-size:12px;color:var(--ink2)}.card .v{font-size:28px;font-weight:800;margin-top:2px}
.card.ok .v{color:var(--ok)}.card.bad .v{color:var(--bad)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:13px}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{background:#faf7f1;font-weight:700;white-space:nowrap}
tr:last-child td{border-bottom:none}
.badge{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700;color:#fff}
.b-ok{background:var(--ok)}.b-bad{background:var(--bad)}.b-warn{background:var(--warn)}
.num{text-align:right;font-variant-numeric:tabular-nums}
details{background:var(--card);border:1px solid var(--line);border-radius:12px;margin-bottom:10px;overflow:hidden}
details>summary{cursor:pointer;padding:11px 14px;font-weight:700;display:flex;gap:10px;align-items:center;list-style:none}
details>summary::-webkit-details-marker{display:none}
details>summary .dot{width:9px;height:9px;border-radius:50%;display:inline-block}
details .inner{padding:0 14px 12px}
.bar{height:6px;background:#eee6d6;border-radius:999px;overflow:hidden;flex:1;min-width:80px;max-width:240px}
.bar i{display:block;height:100%;background:var(--ok)}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.shots figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.shots img{width:100%;display:block;border-bottom:1px solid var(--line)}
.shots figcaption{padding:8px 10px;font-size:12px;color:var(--ink2)}
code{background:#f1ece2;padding:1px 5px;border-radius:5px;font-size:12px}
.bug{border-left:4px solid var(--bad)}
.foot{margin-top:40px;font-size:12px;color:var(--ink2)}
</style></head><body><div class="wrap">
<h1>大福食刻 DAFU MOMENT · 自动化测试报告</h1>
<div class="sub">生成时间 ${esc(now_local)} ｜ 被测环境 <code>${esc(report.base)}</code> ｜ Go 后端 + Vue 3 前端 + MySQL/Redis/MinIO</div>
<div class="cards">
  <div class="card"><div class="k">用例总数</div><div class="v">${totals.total}</div></div>
  <div class="card ok"><div class="k">通过</div><div class="v">${totals.pass}</div></div>
  <div class="card ${totals.fail ? 'bad' : ''}"><div class="k">失败</div><div class="v">${totals.fail}</div></div>
  <div class="card"><div class="k">通过率</div><div class="v">${totals.total ? ((totals.pass / (totals.pass + totals.fail || 1)) * 100).toFixed(1) : '0.0'}%</div></div>
  <div class="card"><div class="k">套件数</div><div class="v">${suites.length}</div></div>
</div>

<h2>一、分层结果</h2>
<table><thead><tr><th>层</th><th>套件</th><th class="num">通过</th><th class="num">失败</th><th class="num">跳过</th><th class="num">耗时</th><th>通过率</th></tr></thead><tbody>
${suites.map((s) => {
    const pct = s.pass + s.fail ? (s.pass / (s.pass + s.fail)) * 100 : 100;
    return `<tr><td><span class="badge" style="background:${layer_color[s.layer] || '#64748b'}">${esc(s.layer)}</span></td><td>${esc(s.title)}</td><td class="num">${s.pass}</td><td class="num">${s.fail ? `<b style="color:var(--bad)">${s.fail}</b>` : 0}</td><td class="num">${s.skip}</td><td class="num">${s.duration_ms ? (s.duration_ms / 1000).toFixed(1) + 's' : '—'}</td><td><div class="bar"><i style="width:${pct.toFixed(1)}%;background:${pct === 100 ? 'var(--ok)' : 'var(--bad)'}"></i></div></td></tr>`;
}).join('\n')}
</tbody></table>

<h2>二、失败清单</h2>
${failed.length === 0 ? '<div class="card">无失败用例 🎉</div>' : `<table><thead><tr><th>套件</th><th>用例</th><th>描述</th><th>原因</th></tr></thead><tbody>${failed.map((f) => `<tr><td>${esc(f.suite)}</td><td><code>${esc(f.id)}</code></td><td>${esc(f.desc)}</td><td>${esc(String(f.msg || '').slice(0, 300))}</td></tr>`).join('')}</tbody></table>`}

<h2>三、本次测试发现并修复的缺陷</h2>
${bugs.length === 0 ? '<div class="card">无记录</div>' : bugs.map((b, i) => `<div class="card bug" style="margin-bottom:10px"><b>#${i + 1} ${esc(b.title)}</b><div class="sub">位置 <code>${esc(b.location)}</code> ｜ 回归 <code>${esc(b.regression)}</code></div><div style="margin-top:6px;font-size:13px"><b>影响：</b>${esc(b.impact)}<br><b>根因：</b>${esc(b.root_cause)}<br><b>修复：</b>${esc(b.fix)}</div></div>`).join('')}

<h2>四、套件明细</h2>
${suites.map((s) => {
    const okc = s.cases.filter((c) => c.ok).length;
    const pct = s.cases.length ? (okc / s.cases.length) * 100 : 100;
    return `<details ${s.fail ? 'open' : ''}><summary><span class="dot" style="background:${s.fail ? 'var(--bad)' : 'var(--ok)'}"></span>${esc(s.title)}<span class="sub">${s.pass} 通过 / ${s.fail} 失败</span><span class="bar"><i style="width:${pct.toFixed(1)}%;background:${s.fail ? 'var(--bad)' : 'var(--ok)'}"></i></span></summary><div class="inner"><table><thead><tr><th style="width:220px">编号</th><th>用例</th><th style="width:70px">结果</th><th>备注</th></tr></thead><tbody>
${s.cases.map((c) => `<tr><td><code>${esc(c.id)}</code></td><td>${esc(c.desc)}</td><td>${c.ok ? '<span class="badge b-ok">PASS</span>' : '<span class="badge b-bad">FAIL</span>'}</td><td>${esc(c.msg || '')}</td></tr>`).join('\n')}
</tbody></table></div></details>`;
}).join('\n')}

${shots.length ? `<h2>五、页面截图（Playwright 实拍）</h2><div class="shots">${shots.map((f) => `<figure><img src="screenshots/${encodeURIComponent(f)}" alt="${esc(f)}" loading="lazy"><figcaption>${esc(f)}</figcaption></figure>`).join('\n')}</div>` : ''}

<div class="foot">本报告由 <code>code/tests/report.mjs</code> 自动生成，数字来自真实运行结果；原始日志见 <code>report/logs/</code>，机器可读数据见 <code>report/report.json</code>。</div>
</div></body></html>`;
fs.writeFileSync(path.join(REPORT_DIR, 'report.html'), html, 'utf8');

console.log(`\n报告已生成：`);
console.log(`  - ${path.join(REPORT_DIR, 'report.html')}`);
console.log(`  - ${path.join(REPORT_DIR, 'report.json')}`);
console.log(`  - ${path.join(REPORT_DIR, 'SUMMARY.md')}`);
console.log(`\n合计 ${totals.total} 条：通过 ${totals.pass} / 失败 ${totals.fail} / 跳过 ${totals.skip}`);
process.exit(totals.fail > 0 ? 1 : 0);
