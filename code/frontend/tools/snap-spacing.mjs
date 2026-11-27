#!/usr/bin/env node
/**
 * 间距吸附（snap-spacing.mjs）
 *
 * 按《12-间距系统与视觉一致性》的「就近、偏大」规则，把 margin / padding / gap
 * 里的非标 px 吸附到 8pt 阶梯（具体映射见 tools/spacing-rules.mjs）。
 *
 * 不处理的：
 *   - 负值（布局补偿技巧，需人工判断）
 *   - ≤1px（描边级 hairline 微调）
 *   - >48px 按 8px 网格吸附到 --space-* 布局 token
 *
 * 用法：
 *   node tools/snap-spacing.mjs           # 预演，输出每处 old → new
 *   node tools/snap-spacing.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapPx, tokenFor } from './spacing-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');
const SPACING_PROPS = /^(margin|padding|gap|row-gap|column-gap)(-|$)/i;

const stats = { files: 0, tokenized: 0, snapped: 0, skipNeg: 0, skipHair: 0, skipLarge: 0 };
const changes = [];

function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

function snapCss(css, file) {
    const masked = maskComments(css);
    const edits = [];
    const decl = /([-\w]+)\s*:\s*([^;{}]+)(;|$)/g;
    let m;
    while ((m = decl.exec(masked))) {
        const prop = m[1];
        if (prop.startsWith('--')) continue;
        if (!SPACING_PROPS.test(prop)) continue;
        const raw = m[2];
        const lead = raw.length - raw.trimStart().length;
        const value = raw.trim();
        if (!value) continue;
        const valOffset = m[0].indexOf(m[2], m[0].indexOf(':') + 1);
        const vs = m.index + (valOffset >= 0 ? valOffset : m[0].indexOf(':') + 1) + lead;
        // 挖空 var(...)，避免重复处理已 token 化的值
        const cleaned = value.replace(/var\([^)]*\)/g, (x) => ' '.repeat(x.length));
        const re = /(\d+(?:\.\d+)?)px/g;
        let p;
        while ((p = re.exec(cleaned))) {
            const num = Number(p[1]);
            const prev = p.index > 0 ? value[p.index - 1] : '';
            if (prev === '-') { stats.skipNeg++; continue; }
            if (num < 2) { stats.skipHair++; continue; }
            const target = snapPx(num);
            const tok = target ? tokenFor(target) : null;
            if (!target || !tok) { stats.skipLarge++; continue; }
            const isExact = Math.abs(num - target) < 1e-9;
            const start = vs + p.index;
            const end = start + p[0].length;
            edits.push({ start, end, old: p[0], neu: `var(${tok})` });
            if (isExact) stats.tokenized++;
            else {
                stats.snapped++;
                changes.push({ file, prop, old: p[1], neu: target, raw: value });
            }
        }
    }

    if (!edits.length) return css;
    const seen = new Set();
    const unique = edits.filter((e) => {
        const k = `${e.start}:${e.end}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }).sort((a, b) => b.start - a.start);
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
    if (file.endsWith('.css')) {
        out = snapCss(src, rel);
    } else {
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
console.log(`间距吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) {
    console.log(`  ${c.file}  ${c.prop}: ${c.old}px → ${c.neu}px (${c.raw})`);
}
console.log(`\n文件 ${stats.files} 个；吸附 ${stats.snapped} 处；等值 token 化 ${stats.tokenized} 处`);
console.log(`跳过：负值 ${stats.skipNeg}、≤1px 微调 ${stats.skipHair}、无对应 token ${stats.skipLarge}`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
