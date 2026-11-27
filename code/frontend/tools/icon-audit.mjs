#!/usr/bin/env node
/**
 * 图标尺寸审计（icon-audit.mjs）
 * 检查 el-icon :size、svg width/height、图标类 CSS width/height 是否为 16/20/24/32。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const FILES = [];
const ICON_SEL = /(svg|icon|like-img|like img|stars?\b|coin-pill img|type-tab img|duo-btn img|op-btn svg|write-review svg)/i;
const EXCLUDE_SEL = /(avatar|cover|fallback|map|search-box|scroll|banner|logo)/i;
const OK = new Set([16, 20, 24, 32]);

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
function add(file, line, raw) {
    violations++;
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push({ line, raw });
}

walk(ROOT);
for (const file of FILES) {
    const rawSrc = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (file.endsWith('.vue')) {
        for (const m of rawSrc.matchAll(/<el-icon\b[^>]*>/g)) {
            const tag = m[0];
            const s = tag.match(/:size="(\d+)"/);
            if (!s) continue;
            const n = Number(s[1]);
            if (n < 5 || n > 40) continue;
            checked++;
            if (!OK.has(n)) add(rel, rawSrc.slice(0, m.index).split('\n').length, `el-icon :size="${n}"`);
        }
        for (const m of rawSrc.matchAll(/<svg\b[^>]*>/g)) {
            const tag = m[0];
            for (const a of tag.matchAll(/(\s)(width|height)="(\d+)"/g)) {
                const n = Number(a[3]);
                if (n < 5 || n > 40) continue;
                checked++;
                if (!OK.has(n)) add(rel, rawSrc.slice(0, m.index + a.index).split('\n').length, `svg ${a[2]}="${n}"`);
            }
        }
    }
    const src = maskComments(rawSrc);
    const style = file.endsWith('.vue')
        ? src.replace(/^[\s\S]*?<style(?:\s+[^>]*)?>/, '').replace(/<\/style>[\s\S]*$/, '')
        : src;
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rule.exec(style))) {
        const sel = m[1].trim().split('\n').pop().trim();
        if (!ICON_SEL.test(sel) || EXCLUDE_SEL.test(sel)) continue;
        const body = m[2];
        for (const d of body.matchAll(/(?:^|;)\s*(width|height)\s*:\s*(\d+(?:\.\d+)?)px/g)) {
            const n = Number(d[2]);
            if (n < 5 || n > 40) continue;
            checked++;
            if (!OK.has(n)) add(rel, style.slice(0, m.index).split('\n').length, `${sel} ${d[1]}:${n}px`);
        }
    }
}

console.log('='.repeat(64));
console.log('大福食刻 · 图标尺寸审计（16/20/24/32）');
console.log('='.repeat(64));
console.log(`检查 ${checked} 处；违规 ${violations} 处`);
for (const [f, arr] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)) {
    console.log(`  ${f}: ${arr.length} 处`);
    for (const x of arr.slice(0, 3)) console.log(`    L${x.line} ${x.raw}`);
}
if (violations) { console.log('\n图标审计失败。'); process.exit(1); }
console.log('\n图标审计通过。');
process.exit(0);
