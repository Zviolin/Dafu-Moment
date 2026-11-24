#!/usr/bin/env node
/**
 * 行高审计（leading-audit.mjs）
 *
 * 同一规则内已有 font-size: var(--text-*) 时，line-height 必须是
 * 对应的 var(--leading-*)，或 1 / 0 / normal / inherit 这类显式值。
 * 无 font-size 的规则不强制（继承或控件高度）。
 *
 * 用法：node tools/leading-audit.mjs；有违规退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { LEADING_BY_FONT_TOKEN } from './leading-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const FILES = [];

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

let checked = 0, violations = 0, noFont = 0;
const byFile = new Map();

walk(ROOT);
for (const file of FILES) {
    const src = maskComments(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rule.exec(src))) {
        const body = m[2];
        const fsMatch = body.match(/font-size\s*:\s*var\((--text-[a-z0-9-]+)\)/);
        const lh = body.match(/line-height\s*:\s*([^;]+)/);
        if (!lh) continue;
        if (!fsMatch) { noFont++; continue; }
        checked++;
        const rawVal = lh[1].trim();
        if (/^(?:1|0|normal|inherit|initial|unset|revert)$/.test(rawVal)) continue;
        if (/^var\(--leading-/.test(rawVal)) continue;
        violations++;
        const line = src.slice(0, m.index).split('\n').length;
        if (!byFile.has(rel)) byFile.set(rel, []);
        byFile.get(rel).push({ line, font: fsMatch[1], lh: rawVal, expected: LEADING_BY_FONT_TOKEN[fsMatch[1]] });
    }
}

console.log('='.repeat(64));
console.log('大福食刻 · 行高审计（Ant (fontSize+8)/fontSize）');
console.log('='.repeat(64));
console.log(`带字号规则的 line-height：${checked} 条；无 font-size 规则：${noFont} 条（不强制）`);
console.log(`违规：${violations} 条`);
for (const [f, arr] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)) {
    console.log(`  ${f}: ${arr.length} 条`);
}
if (violations) {
    console.log('\n示例：');
    for (const [f, arr] of byFile) {
        for (const x of arr.slice(0, 2)) console.log(`  ${f}:${x.line} ${x.font} / line-height:${x.lh} → var(${x.expected})`);
    }
    console.log('\n行高审计失败。');
    process.exit(1);
}
console.log('\n行高审计通过。');
process.exit(0);
