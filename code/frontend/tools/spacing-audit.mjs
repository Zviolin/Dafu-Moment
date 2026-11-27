#!/usr/bin/env node
/**
 * 间距审计（spacing-audit.mjs）
 *
 * 扫描 frontend/src 下所有 .vue / .css，找出 margin / padding / gap
 * 里不在 8pt 阶梯上的魔法值，按「文件 × 实际值 → 建议档位」输出清单，
 * 用于逐页把间距收敛到 --sp-* token。
 *
 * 用法：
 *   node tools/spacing-audit.mjs              # 打印报告
 *   node tools/spacing-audit.mjs --md out.md  # 额外写出 Markdown
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapPx, tokenFor } from './spacing-rules.mjs';

/** 注释替换为等长空格，避免把文档里的 219px / 744 条当成样式声明 */
function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

const ROOT = path.resolve(process.cwd(), 'src');
const FILES = [];

/** 递归收集 .vue / .css */
function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
            walk(p);
        } else if (/\.(vue|css)$/.test(e.name)) {
            FILES.push(p);
        }
    }
}

/**
 * 合法档位：0 / 2(描边) / 4 / 8 / 12 / 16 / 24 / 32 / 48
 * 以及百分比 / auto / var() / calc() / 负值（负 margin 属布局技巧，单独标注）
 */
const ALLOWED = new Set([1, 2, 4, 8, 12, 16, 24, 32, 40, 48]);

// margin / padding / gap 声明，取其中的 px 值（支持 1~4 值简写与负值）
const DECL = /\b(margin|padding|gap|row-gap|column-gap)(-[a-z]+)?\s*:\s*([^;}]+)/g;
const PX = /(-?\d+(?:\.\d+)?)px/g;

const byFile = new Map();
const valueHist = new Map();
let totalDecl = 0, offendingDecl = 0, offendingValues = 0;

walk(ROOT);

for (const file of FILES) {
    const src = maskComments(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    let m;
    DECL.lastIndex = 0;
    while ((m = DECL.exec(src))) {
        const prop = m[1] + (m[2] || '');
        const valueExpr = m[3].trim();
        // 已经 token 化的片段挖空后再找残留 px；混合写法（var(--sp-2) 10px）也能被统计到
        const cleaned = valueExpr.replace(/var\([^)]*\)/g, (x) => ' '.repeat(x.length));
        const line = src.slice(0, m.index).split('\n').length;
        let p;
        PX.lastIndex = 0;
        const bad = [];
        while ((p = PX.exec(cleaned))) {
            const num = Number(p[1]);
            const abs = Math.abs(num);
            valueHist.set(num, (valueHist.get(num) || 0) + 1);
            // 1px 描边微调、负值布局技巧：单独归类；>48px 必须吸附到 --space-* 8px 网格
            if (abs < 2 || num < 0) continue;
            if (!ALLOWED.has(abs)) bad.push(num);
        }
        totalDecl++;
        if (bad.length) {
            offendingDecl++;
            offendingValues += bad.length;
            if (!byFile.has(rel)) byFile.set(rel, []);
            byFile.get(rel).push({
                line,
                prop,
                raw: valueExpr,
                bad,
                fix: valueExpr.replace(PX, (_, n) => {
                    const a = Math.abs(Number(n));
                    const t = snapPx(a);
                    const tok = t ? tokenFor(t) : null;
                    return ALLOWED.has(a) || !tok ? `${n}px` : `var(${tok})`;
                }),
            });
        }
    }
}

/* ---------- 输出 ---------- */
const hist = [...valueHist.entries()].sort((a, b) => b[1] - a[1]);

console.log(`\n${'='.repeat(64)}`);
console.log('大福食刻 · 间距审计（8pt Grid）');
console.log('='.repeat(64));
console.log(`扫描文件：${FILES.length} 个`);
console.log(`间距声明：${totalDecl} 条，其中违规 ${offendingDecl} 条（${(offendingDecl / totalDecl * 100).toFixed(1)}%）`);
console.log(`违规像素值：${offendingValues} 处`);

console.log(`\n【不同数值使用频次】共 ${hist.length} 种`);
for (const [v, n] of hist.slice(0, 22)) {
    const ok = v < 0 || ALLOWED.has(v);
    const t = snapPx(v);
    const tok = t ? tokenFor(t) : null;
    const sug = v < 0 ? '  （负值布局补偿，保留）' : (ok ? '' : `  → 吸附到 ${t}px (var(${tok}))`);
    console.log(`  ${String(v).padStart(4)}px  ${String(n).padStart(4)} 处  ${ok ? '✅' : '❌'}${sug}`);
}

console.log(`\n【违规最多的文件】Top 15`);
const fileRank = [...byFile.entries()]
    .map(([f, arr]) => [f, arr.length, arr.reduce((s, x) => s + x.bad.length, 0)])
    .sort((a, b) => b[2] - a[2]);
for (const [f, decls, vals] of fileRank.slice(0, 15)) {
    console.log(`  ${String(vals).padStart(4)} 处 / ${String(decls).padStart(3)} 条  ${f}`);
}

console.log(`\n【建议迁移顺序】按违规量从多到少，一次改一个文件，改完跑 E2E 确认视觉无回归。`);
console.log(`   合计 ${fileRank.length} 个文件需要整理。\n`);

/* ---------- Markdown 报告 ---------- */
const mdIdx = process.argv.indexOf('--md');
if (mdIdx > -1 && process.argv[mdIdx + 1]) {
    const out = process.argv[mdIdx + 1];
    const lines = [
        '# 间距审计报告（8pt Grid）',
        '',
        `- 扫描：${FILES.length} 个文件`,
        `- 间距声明 ${totalDecl} 条，违规 **${offendingDecl}** 条（${(offendingDecl / totalDecl * 100).toFixed(1)}%），涉及 ${offendingValues} 个像素值`,
        `- 合法档位：1（hairline）/ 2 / 4 / 8 / 12 / 16 / 24 / 32 / 40 / 48 px；>48px 必须为 8px 网格并使用 --space-*`,
        '',
        '## 数值分布',
        '',
        '| 值 | 使用次数 | 状态 | 建议 |',
        '|--|--|--|--|',
        ...hist.map(([v, n]) => {
            const ok = v < 0 || ALLOWED.has(v);
            const t = snapPx(v);
            const tok = t ? tokenFor(t) : null;
            const sug = v < 0 ? '负值布局补偿，保留' : (ok ? '—' : `吸附 ${t}px → var(${tok})`);
            return `| ${v}px | ${n} | ${ok ? '✅ 合法' : '❌ 违规'} | ${sug} |`;
        }),
        '',
        '## 按文件明细（违规量降序）',
        '',
        ...fileRank.flatMap(([f, decls, vals]) => [
            `### ${f} — ${vals} 处 / ${decls} 条`,
            '',
            '| 行 | 声明 | 当前值 | 建议 |',
            '|--|--|--|--|',
            ...byFile.get(f).map((x) => `| ${x.line} | \`${x.prop}\` | \`${x.raw}\` | \`${x.fix}\` |`),
            '',
        ]),
    ];
    fs.writeFileSync(out, lines.join('\n'), 'utf8');
    console.log(`Markdown 报告已写入：${out}\n`);
}

if (offendingValues > 0) {
    console.log(`间距审计失败：仍有 ${offendingValues} 个非标值。`);
    process.exit(1);
}
console.log('间距审计通过：所有 2–48px 间距均在档位内。');
process.exit(0);
