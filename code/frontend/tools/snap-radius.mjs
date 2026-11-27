#!/usr/bin/env node
/**
 * 圆角吸附（snap-radius.mjs）
 *
 * 把 border-radius 的 px 值收敛到 2/4/6/8/12/16/24；
 * 999px → --radius-pill，50% → --radius-circle；0 保留。
 *
 * 用法：
 *   node tools/snap-radius.mjs           # 预演
 *   node tools/snap-radius.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { radiusTarget, radiusTokenFor } from './radius-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');
const stats = { files: 0, changed: 0, exact: 0, skipped: 0 };
const changes = [];

function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

function snapCss(css, file) {
    const masked = maskComments(css);
    const edits = [];
    const decl = /border-radius\s*:\s*([^;{}]+)(;|$)/g;
    let m;
    while ((m = decl.exec(masked))) {
        const raw = m[1];
        const lead = raw.length - raw.trimStart().length;
        const value = raw.trim();
        if (!value) continue;
        const valOffset = m[0].indexOf(m[1]);
        const vs = m.index + (valOffset >= 0 ? valOffset : 0) + lead;
        const cleaned = value.replace(/var\([^)]*\)/g, (x) => ' '.repeat(x.length));
        const pxRe = /(\d+(?:\.\d+)?)px/g;
        const pctRe = /(\d+(?:\.\d+)?)%/g;
        let p;
        while ((p = pxRe.exec(cleaned))) {
            const num = Number(p[1]);
            const target = radiusTarget(num);
            const tok = target ? radiusTokenFor(target) : null;
            if (!tok) { stats.skipped++; continue; }
            edits.push({ start: vs + p.index, end: vs + p.index + p[0].length, neu: `var(${tok})`, old: p[0], target });
            if (Math.abs(num - target) < 1e-9) stats.exact++;
            else { stats.changed++; changes.push({ file, old: `${p[1]}px`, target, tok }); }
        }
        while ((p = pctRe.exec(cleaned))) {
            const num = Number(p[1]);
            if (num !== 50) continue;
            edits.push({ start: vs + p.index, end: vs + p.index + p[0].length, neu: 'var(--radius-circle)', old: p[0], target: 50 });
            stats.exact++;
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
console.log(`圆角吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) console.log(`  ${c.file}  ${c.old} → ${c.target}px (var(${c.tok}))`);
console.log(`\n文件 ${stats.files} 个；吸附 ${stats.changed} 处；等值 token 化 ${stats.exact} 处；无法映射 ${stats.skipped} 处`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
