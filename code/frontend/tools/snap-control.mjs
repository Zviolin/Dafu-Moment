#!/usr/bin/env node
/**
 * 控件高度吸附（snap-control.mjs）
 *
 * 只处理按钮类选择器（btn/button/submit/action/back/write/duo/fav/want/done/chip/pill/tab…）
 * 的 height / min-height，吸附到 24/32/40/44/48。
 * 跳过 img/svg/::before/::after/fallback/cover/bar/dot/line 等非控件高度。
 *
 * 用法：
 *   node tools/snap-control.mjs           # 预演
 *   node tools/snap-control.mjs --apply   # 写入
 */
import fs from 'node:fs';
import path from 'node:path';
import { CONTROL_TOKEN, controlTarget } from './control-rules.mjs';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');
const BUTTON_SEL = /(btn|button|submit|op-btn|action|back|write|duo-btn|fav|want|done|add-btn|del-btn|ghost-btn|chip|pill|toggle|tab)/i;
const EXCLUDE_SEL = /(img|svg|::|fallback|cover|\bbar\b|dot|line|avatar)/i;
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
        const selPart = m[1].trim().split('\n').pop().trim();
        if (!BUTTON_SEL.test(selPart) || EXCLUDE_SEL.test(selPart)) continue;
        const body = m[2];
        const bodyOffset = m.index + m[0].indexOf('{') + 1;
        const decl = /(?:^|;)\s*(height|min-height)\s*:\s*([^;]+)/g;
        let d;
        while ((d = decl.exec(body))) {
            const raw = d[2].trim();
            const px = raw.match(/^(\d+(?:\.\d+)?)px$/);
            if (!px) { stats.skipped++; continue; }
            const num = Number(px[1]);
            const target = controlTarget(num);
            const tok = target ? CONTROL_TOKEN[target] : null;
            if (!tok) { stats.skipped++; continue; }
            const valStart = bodyOffset + d.index + d[0].indexOf(d[2]);
            edits.push({
                start: valStart,
                end: valStart + d[2].length,
                neu: `var(${tok})`,
                old: raw,
                target,
                sel: selPart,
            });
            if (Math.abs(num - target) < 1e-9) stats.exact++;
            else { stats.changed++; changes.push({ file, sel: selPart, old: raw, target, tok }); }
        }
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
console.log(`控件高度吸附${APPLY ? '（已写入）' : '（预演）'}`);
console.log('='.repeat(64));
for (const c of changes) console.log(`  ${c.file}  ${c.sel}  ${c.old} → ${c.target}px (var(${c.tok}))`);
console.log(`\n文件 ${stats.files} 个；吸附 ${stats.changed} 处；等值 token 化 ${stats.exact} 处；跳过 ${stats.skipped} 处`);
if (!APPLY && stats.files) console.log('确认后加 --apply 写入。');
