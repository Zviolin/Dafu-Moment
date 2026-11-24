#!/usr/bin/env node
/**
 * 图标尺寸吸附（snap-icon.mjs）
 *
 * 1) 模板：<el-icon :size="N">、<svg width/height="N">
 * 2) 样式：图标类选择器里的 width / height
 * 目标：16 / 20 / 24 / 32；>40px 装饰图保留。
 *
 * 用法：
 *   node tools/snap-icon.mjs           # 预演
 *   node tools/snap-icon.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { ICON_TOKEN, iconTarget } from './icon-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');
const ICON_SEL = /(svg|icon|like-img|like img|stars?\b|coin-pill img|type-tab img|duo-btn img|op-btn svg|write-review svg)/i;
const EXCLUDE_SEL = /(avatar|cover|fallback|map|search-box|scroll|banner|logo)/i;
const stats = { files: 0, changed: 0, exact: 0, skipped: 0 };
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
        const sel = m[1].trim().split('\n').pop().trim();
        if (!ICON_SEL.test(sel) || EXCLUDE_SEL.test(sel)) continue;
        const body = m[2];
        const bodyOffset = m.index + m[0].indexOf('{') + 1;
        const decl = /(?:^|;)\s*(width|height)\s*:\s*([^;]+)/g;
        let d;
        while ((d = decl.exec(body))) {
            const raw = d[2].trim();
            const px = raw.match(/^(\d+(?:\.\d+)?)px$/);
            if (!px) continue;
            const num = Number(px[1]);
            const target = iconTarget(num);
            const tok = target ? ICON_TOKEN[target] : null;
            if (!tok) { stats.skipped++; continue; }
            const valStart = bodyOffset + d.index + d[0].indexOf(d[2]);
            edits.push({ start: valStart, end: valStart + d[2].length, neu: `var(${tok})`, old: raw, target, sel });
            if (Math.abs(num - target) < 1e-9) stats.exact++;
            else { stats.changed++; changes.push({ file, sel, old: raw, target, tok }); }
        }
    }
    if (!edits.length) return css;
    const unique = edits.sort((a, b) => b.start - a.start);
    let out = css;
    for (const e of unique) out = out.slice(0, e.start) + e.neu + out.slice(e.end);
    return out;
}

function snapTemplate(src, file) {
    let out = src;
    out = out.replace(/<el-icon\b[^>]*>/g, (tag) => tag.replace(/:size="(\d+)"/, (whole, n) => {
        const target = iconTarget(Number(n));
        if (!target) return whole;
        if (target === Number(n)) stats.exact++;
        else { stats.changed++; changes.push({ file, sel: 'el-icon', old: `${n}px`, target, tok: ICON_TOKEN[target] }); }
        return `:size="${target}"`;
    }));
    out = out.replace(/<svg\b[^>]*>/g, (tag) => tag.replace(/(\s)(width|height)="(\d+)"/g, (whole, sp, prop, n) => {
        const target = iconTarget(Number(n));
        if (!target) { stats.skipped++; return whole; }
        if (target === Number(n)) { stats.exact++; return whole; }
        stats.changed++;
        changes.push({ file, sel: `svg[${prop}]`, old: `${n}px`, target, tok: ICON_TOKEN[target] });
        return `${sp}${prop}="${target}"`;
    }));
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
        out = snapTemplate(out, rel);
    }
    if (out !== src) {
        stats.files++;
        if (APPLY) fs.writeFileSync(file, out);
    }
}

console.log('='.repeat(64));
console.log(`图标尺寸吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) console.log(`  ${c.file}  ${c.sel}  ${c.old} → ${c.target}px`);
console.log(`\n文件 ${stats.files} 个；吸附 ${stats.changed} 处；等值 ${stats.exact} 处；跳过 ${stats.skipped} 处`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
