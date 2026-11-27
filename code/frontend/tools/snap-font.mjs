#!/usr/bin/env node
/**
 * 字号吸附（snap-font.mjs）
 *
 * 把 font-size 的非标值按「就近、偏大」收敛到 Ant v6 推导的：
 *   12 / 14 / 16 / 20 / 24 / 30 / 38 / 46 / 56 / 68px
 * 对应 token：--text-xs … --text-3xl / --text-display-1 … 3。
 * >68px 的超大展示值保留，不改。
 *
 * 用法：
 *   node tools/snap-font.mjs           # 预演，输出每处 old → new
 *   node tools/snap-font.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { FONT_TOKEN, fontTarget } from './font-rules.mjs';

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
    const decl = /font-size\s*:\s*([^;{}]+)(;|$)/g;
    let m;
    while ((m = decl.exec(masked))) {
        const raw = m[1];
        const lead = raw.length - raw.trimStart().length;
        const value = raw.trim();
        if (!value) continue;
        const valOffset = m[0].indexOf(m[1]);
        const vs = m.index + (valOffset >= 0 ? valOffset : 0) + lead;
        const cleaned = value.replace(/var\([^)]*\)/g, (x) => ' '.repeat(x.length));
        const re = /(\d+(?:\.\d+)?)px/g;
        let p;
        while ((p = re.exec(cleaned))) {
            const num = Number(p[1]);
            const target = fontTarget(num);
            if (!target) { stats.skipped++; continue; }
            const isExact = Math.abs(num - target) < 1e-9;
            edits.push({
                start: vs + p.index,
                end: vs + p.index + p[0].length,
                neu: `var(${FONT_TOKEN[target]})`,
                old: p[0],
                target,
            });
            if (isExact) stats.exact++;
            else {
                stats.changed++;
                changes.push({ file, old: p[1], target, raw: value });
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
console.log(`字号吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) console.log(`  ${c.file}  ${c.old}px → ${c.target}px (${c.raw})`);
console.log(`\n文件 ${stats.files} 个；吸附 ${stats.changed} 处；等值 token 化 ${stats.exact} 处；>68px 保留 ${stats.skipped} 处`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
