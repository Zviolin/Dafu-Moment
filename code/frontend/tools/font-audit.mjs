#!/usr/bin/env node
/**
 * 字号审计（font-audit.mjs）
 *
 * 扫描 src 下所有 .vue / .css 的 font-size，检查是否落在 Ant 推导的
 * 12 / 14 / 16 / 20 / 24 / 30 / 38 / 46 / 56 / 68 档位；>68px 额外保留。
 *
 * 用法：
 *   node tools/font-audit.mjs              # 终端报告；有违规退出码 1
 *   node tools/font-audit.mjs --md out.md  # 额外写出 Markdown
 */
import fs from 'node:fs';
import path from 'node:path';
import { FONT_TOKEN, fontTarget } from './font-rules.mjs';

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

const DECL = /font-size\s*:\s*([^;{}]+)/g;
const PX = /(\d+(?:\.\d+)?)px/g;
const hist = new Map();
const byFile = new Map();
let total = 0, offendingValues = 0, display = 0;

walk(ROOT);
for (const file of FILES) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    DECL.lastIndex = 0;
    let m;
    while ((m = DECL.exec(src))) {
        const value = m[1].trim();
        const line = src.slice(0, m.index).split('\n').length;
        PX.lastIndex = 0;
        let p;
        while ((p = PX.exec(value))) {
            const n = Number(p[1]);
            total++;
            hist.set(n, (hist.get(n) || 0) + 1);
            if (n > 68) { display++; continue; }
            if (FONT_TOKEN[n]) continue;
            offendingValues++;
            if (!byFile.has(rel)) byFile.set(rel, []);
            byFile.get(rel).push({ line, raw: value, bad: n, target: fontTarget(n) });
        }
    }
}

const histSorted = [...hist.entries()].sort((a, b) => b[1] - a[1]);
console.log('='.repeat(64));
console.log('大福食刻 · 字号审计（12/14/16/20/24/30/38/46/56/68）');
console.log('='.repeat(64));
console.log(`扫描：${FILES.length} 个文件；font-size 像素值 ${total} 处`);
console.log(`违规 ${offendingValues} 处；>68px 额外展示值 ${display} 处（保留）`);
console.log('\n【数值分布】');
for (const [v, n] of histSorted) {
    const ok = FONT_TOKEN[v] || v > 68;
    const sug = ok ? (v > 68 ? '额外展示值，保留' : '—') : `→ ${fontTarget(v)}px (var(${FONT_TOKEN[fontTarget(v)]}))`;
    console.log(`  ${String(v).padStart(5)}px ${String(n).padStart(4)} 处 ${ok ? '✅' : '❌'} ${sug}`);
}
if (byFile.size) {
    console.log('\n【违规文件】');
    for (const [f, arr] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)) {
        console.log(`  ${f}: ${arr.length} 处`);
    }
}

const mdIdx = process.argv.indexOf('--md');
if (mdIdx > -1 && process.argv[mdIdx + 1]) {
    const out = process.argv[mdIdx + 1];
    const lines = [
        '# 字号审计报告（Ant 12/14/16/20/24/30/38/46/56/68）',
        '',
        `- 扫描：${FILES.length} 个文件`,
        `- font-size 像素值 ${total} 处；违规 **${offendingValues}** 处；>68px 额外展示值 ${display} 处保留`,
        '',
        '## 数值分布',
        '',
        '| 值 | 使用次数 | 状态 | 建议 |',
        '|--|--|--|--|',
        ...histSorted.map(([v, n]) => {
            const ok = FONT_TOKEN[v] || v > 68;
            const sug = ok ? (v > 68 ? '额外展示值，保留' : '—') : `吸附 ${fontTarget(v)}px → var(${FONT_TOKEN[fontTarget(v)]})`;
            return `| ${v}px | ${n} | ${ok ? '✅ 合法' : '❌ 违规'} | ${sug} |`;
        }),
        '',
        '## 违规明细',
        '',
        '| 文件 | 行 | 当前值 | 建议 |',
        '|--|--|--|--|',
        ...[...byFile.entries()].flatMap(([f, arr]) => arr.map((x) => `| ${f} | ${x.line} | \`${x.raw}\` | ${x.target}px |`)),
    ];
    fs.writeFileSync(out, lines.join('\n'), 'utf8');
    console.log(`\nMarkdown 报告已写入：${out}`);
}

if (offendingValues > 0) {
    console.log(`\n字号审计失败：仍有 ${offendingValues} 处非标字号。`);
    process.exit(1);
}
console.log('\n字号审计通过。');
process.exit(0);
