#!/usr/bin/env node
/**
 * 行高吸附（snap-leading.mjs）
 *
 * 对同一个 CSS 规则内已有 font-size: var(--text-*) 的声明，
 * 把 line-height 改为对应的 Ant 公式 token：
 *   12→--leading-xs  14→--leading-sm ... 68→--leading-display-3
 *
 * 保留 line-height: 1 / 0 / normal / inherit；无 font-size 的规则不动。
 *
 * 用法：
 *   node tools/snap-leading.mjs           # 预演
 *   node tools/snap-leading.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { LEADING_BY_FONT_TOKEN } from './leading-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');
const stats = { files: 0, changed: 0, skipped: 0 };
const changes = [];

function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

function snapCss(css, file) {
    const masked = maskComments(css);
    const edits = [];
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rule.exec(masked))) {
        const body = m[2];
        const fsMatch = body.match(/font-size\s*:\s*var\((--text-[a-z0-9-]+)\)/);
        if (!fsMatch) continue;
        const leadingTok = LEADING_BY_FONT_TOKEN[fsMatch[1]];
        if (!leadingTok) continue;
        const lh = body.match(/line-height\s*:\s*([^;]+)(;?)/);
        if (!lh) continue;
        const rawVal = lh[1].trim();
        if (/^(?:1|0|normal|inherit|initial|unset|revert)$/.test(rawVal)) { stats.skipped++; continue; }
        if (/^var\(--leading-/.test(rawVal)) continue;
        const important = /!important/.test(rawVal) ? ' !important' : '';
        const bodyOffset = m.index + m[0].indexOf('{') + 1;
        const valStart = bodyOffset + lh.index + lh[0].indexOf(lh[1]);
        edits.push({
            start: valStart,
            end: valStart + lh[1].length,
            neu: `var(${leadingTok})${important}`,
            old: rawVal,
            token: leadingTok,
        });
        stats.changed++;
        changes.push({ file, old: rawVal, token: leadingTok });
    }
    if (!edits.length) return css;
    const unique = edits.sort((a, b) => b.start - a.start);
    let out = css;
    for (const e of unique) out = out.slice(0, e.start) + e.neu + out.slice(e.end);
    return out;
}

function walk(dir, files = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
            walk(p, files);
        } else if (/\.(vue|css)$/.test(e.name)) files.push(p);
    }
    return files;
}

for (const file of walk(ROOT)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    let out = src;
    if (file.endsWith('.css')) out = snapCss(src, rel);
    else {
        out = src.replace(/<style(?:\s+[^>]*)?>([\s\S]*?)<\/style>/gi, (whole, css) => {
            const next = snapCss(css, rel);
            return next === css ? whole : whole.replace(css, next);
        });
    }
    if (out !== src) {
        stats.files++;
        if (APPLY) fs.writeFileSync(file, out);
    }
}

console.log('='.repeat(64));
console.log(`行高吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) console.log(`  ${c.file}  ${c.old} → var(${c.token})`);
console.log(`\n文件 ${stats.files} 个；行高改写 ${stats.changed} 处；保留 1/0/normal ${stats.skipped} 处`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
