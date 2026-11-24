#!/usr/bin/env node
/**
 * 控件高度审计（control-audit.mjs）
 * 按钮类选择器的 height / min-height 必须是 --control-height-* 或非 px 值。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const FILES = [];
const BUTTON_SEL = /(btn|button|submit|op-btn|action|back|write|duo-btn|fav|want|done|add-btn|del-btn|ghost-btn|chip|pill|toggle|tab)/i;
const EXCLUDE_SEL = /(img|svg|::|fallback|cover|\bbar\b|dot|line|avatar)/i;

function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
            walk(p);
        } else if (/\.(vue|css)$/.test(e.name)) FILES.push(p);
    }
}

function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

let checked = 0, violations = 0;
const byFile = new Map();
walk(ROOT);
for (const file of FILES) {
    const src = maskComments(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rule.exec(src))) {
        const sel = m[1].trim().split('\n').pop().trim();
        if (!BUTTON_SEL.test(sel) || EXCLUDE_SEL.test(sel)) continue;
        const body = m[2];
        const decl = /(?:^|;)\s*(height|min-height)\s*:\s*([^;]+)/g;
        let d;
        while ((d = decl.exec(body))) {
            const raw = d[2].trim();
            if (!/^\d+(?:\.\d+)?px$/.test(raw)) continue;
            const num = Number(raw.replace('px', ''));
            if (num >= 60) continue; // 上传占位块等大尺寸容器，不是控件高度
            checked++;
            violations++;
            if (!byFile.has(rel)) byFile.set(rel, []);
            byFile.get(rel).push({ line: src.slice(0, m.index).split('\n').length, sel, raw });
        }
    }
}

console.log('='.repeat(64));
console.log('大福食刻 · 控件高度审计（24/32/40/44/48）');
console.log('='.repeat(64));
console.log(`按钮类 px 高度：${checked} 条；违规：${violations} 条`);
for (const [f, arr] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)) {
    console.log(`  ${f}: ${arr.length} 处`);
    for (const x of arr.slice(0, 2)) console.log(`    L${x.line} ${x.sel} ${x.raw}`);
}
if (violations) { console.log('\n控件高度审计失败。'); process.exit(1); }
console.log('\n控件高度审计通过。');
process.exit(0);
