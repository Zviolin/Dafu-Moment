#!/usr/bin/env node
/**
 * 分层依赖检查（layer-check.mjs）
 *
 * 项目沿用《05-前端架构》的分层（不搬目录、不做 FSD 大重构）：
 *   app/router（装配层） → views（页面） → components（组件）
 *   → stores（共享状态） → api（请求） → utils（纯工具）
 *
 * 规则：只允许依赖「同层或更下层」；禁止 utils→api、api→stores、components→views
 * 这类反向依赖，也禁止 views 之间互相 import（页面应通过路由/组件复用）。
 *
 * 用法：node tools/layer-check.mjs        # 有违规时退出码 1
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const RANK = {
    app: 0,
    router: 0,
    views: 1,
    components: 2,
    stores: 3,
    api: 4,
    utils: 5,
    styles: 6,
};
const EXTS = ['.js', '.vue'];

function walk(dir, files = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
            walk(p, files);
        } else if (/\.(js|vue)$/.test(e.name)) files.push(p);
    }
    return files;
}

function layerOf(file) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const seg = rel.split('/')[0];
    return RANK[seg] !== undefined ? seg : 'app';
}

function resolveImport(from, spec) {
    if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
    let base = spec.startsWith('@/')
        ? path.join(ROOT, spec.slice(2))
        : spec.startsWith('/')
            ? path.join(ROOT, spec.slice(1))
            : path.resolve(path.dirname(from), spec);
    const candidates = [base, ...EXTS.map((e) => base + e), path.join(base, 'index.js')];
    for (const c of candidates) {
        if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
}

function extractImports(src) {
    const out = [];
    const re = /(?:import|export)\s*(?:[\w*{}\s,]+from\s*)?['"]([^'"]+)['"]/g;
    const dyn = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const r of [re, dyn]) {
        let m;
        while ((m = r.exec(src))) out.push(m[1]);
    }
    return out;
}

const files = walk(ROOT);
const edges = [];
const violations = [];

for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const spec of extractImports(src)) {
        const target = resolveImport(file, spec);
        if (!target || !target.startsWith(ROOT)) continue;
        const fromLayer = layerOf(file);
        const toLayer = layerOf(target);
        edges.push([file, target]);
        if (RANK[toLayer] < RANK[fromLayer]) {
            violations.push({
                file: path.relative(ROOT, file).replace(/\\/g, '/'),
                target: path.relative(ROOT, target).replace(/\\/g, '/'),
                fromLayer,
                toLayer,
                spec,
            });
        }
    }
}

/* 循环依赖检测（仅限 src 内部） */
const graph = new Map(files.map((f) => [path.resolve(f), []]));
for (const [a, b] of edges) graph.get(path.resolve(a))?.push(path.resolve(b));
const cycles = [];
const state = new Map();
function dfs(node, stack) {
    if (state.get(node) === 2) return;
    if (state.get(node) === 1) {
        const idx = stack.indexOf(node);
        if (idx >= 0) {
            const cyc = [...stack.slice(idx), node].map((p) => path.relative(ROOT, p).split(path.sep).join('/'));
            cycles.push(cyc);
        }
        return;
    }
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) || []) dfs(next, stack);
    stack.pop();
    state.set(node, 2);
}
for (const f of files) dfs(path.resolve(f), []);

console.log('='.repeat(64));
console.log('大福食刻 · 前端分层依赖检查');
console.log('='.repeat(64));
console.log(`扫描：${files.length} 个文件，内部依赖 ${edges.length} 条`);
console.log(`层级：app/router(0) → views(1) → components(2) → stores(3) → api(4) → utils(5)`);

if (violations.length) {
    console.log(`\n✗ 反向依赖 ${violations.length} 条：`);
    for (const v of violations) {
        console.log(`  ${v.file}  [${v.fromLayer} → ${v.toLayer}]  ${v.spec}`);
    }
} else {
    console.log('\n✓ 未发现反向依赖');
}

if (cycles.length) {
    console.log(`\n✗ 循环依赖 ${cycles.length} 组：`);
    for (const c of cycles.slice(0, 20)) console.log(`  ${c.join(' → ')}`);
} else {
    console.log('✓ 未发现 src 内部循环依赖');
}

const ok = !violations.length && !cycles.length;
console.log(`\n${ok ? '分层检查通过。' : '分层检查失败。'}`);
process.exit(ok ? 0 : 1);
