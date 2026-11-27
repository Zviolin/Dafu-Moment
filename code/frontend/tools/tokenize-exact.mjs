#!/usr/bin/env node
/**
 * 精确 token 化（tokenize-exact.mjs）
 *
 * 只替换「数值与 token 完全相等」的声明，不吸附、不改像素值，因此是零视觉变更：
 *   - margin / padding / gap：2/4/8/12/16/24/32/40/48px → var(--sp-*)
 *   - font-size：12/14/16/20/24/30/38/46/56/68px → var(--text-* / --text-display-*)
 *   - 已知主题色 hex → var(--brand / --ink / ...)
 *
 * 与 spacing-audit.mjs 的区别：审计脚本会给 10px 建议 12px（会改变视觉）；
 * 本脚本只做安全替换，非标值留给 snap-spacing.mjs 做统一吸附。
 * 2026-12-11 吸附完成后，本脚本再次运行应为 0 处变更。
 *
 * 用法：
 *   node tools/tokenize-exact.mjs           # 预演，只统计
 *   node tools/tokenize-exact.mjs --apply   # 写入文件
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const APPLY = process.argv.includes('--apply');

const SPACING_TOKEN = {
    2: '--sp-hair',
    4: '--sp-1',
    8: '--sp-2',
    12: '--sp-3',
    16: '--sp-4',
    24: '--sp-5',
    32: '--sp-6',
    40: '--sp-7',
    48: '--sp-8',
};
const FONT_TOKEN = {
    12: '--text-xs',
    14: '--text-sm',
    16: '--text-base',
    20: '--text-lg',
    24: '--text-xl',
    28: '--text-2xl',
    36: '--text-3xl',
};
const COLOR_TOKEN = {
    '#c98a1e': '--brand',
    '#a8720f': '--brand-dark',
    '#f5e8cc': '--brand-light',
    '#3a2e1a': '--ink',
    '#b0a18a': '--ink-2',
    '#8a6a3a': '--ink-3',
    '#fffdf5': '--paper',
    '#faf4e3': '--page',
    '#f0e6ce': '--line',
    '#eadfc2': '--paper-line',
    '#ebcf9c': '--sun',
    '#d89a2a': '--star',
    '#3ba76a': '--good',
    '#f59e4c': '--warn',
    '#e5484d': '--bad',
    '#4c8df0': '--fresh',
};
const SPACING_PROPS = /^(margin|padding|gap|row-gap|column-gap)(-|$)/i;
const COLOR_PROPS = /^(color|background|background-color|border|border-color|border-top|border-right|border-bottom|border-left|outline|outline-color|fill|stroke|box-shadow|text-shadow|caret-color|accent-color)$/i;

const stats = { spacing: 0, font: 0, color: 0, files: 0 };

/** 把注释替换为等长空格，保证索引不偏移 */
function maskComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
}

function tokenizeCss(css, file) {
    const masked = maskComments(css);
    const edits = [];
    const decl = /([-\w]+)\s*:\s*([^;{}]+)(;|$)/g;
    let m;
    while ((m = decl.exec(masked))) {
        const prop = m[1];
        if (prop.startsWith('--')) continue; // 自定义属性定义，不能自引用
        const raw = m[2];
        const lead = raw.length - raw.trimStart().length;
        const value = raw.trim();
        if (!value) continue;
        const valOffset = m[0].indexOf(m[2], m[0].indexOf(':') + 1);
        let vs = m.index + (valOffset >= 0 ? valOffset : m[0].indexOf(':') + 1) + lead;
        const ve = vs + value.length;

        // 1) 间距（只处理整段值中的非负、整 px）
        if (SPACING_PROPS.test(prop)) {
            const re = /(\d+(?:\.\d+)?)px/g;
            let p;
            while ((p = re.exec(value))) {
                const num = Number(p[1]);
                if (Number.isInteger(num) && SPACING_TOKEN[num] && p.index > 0 && value[p.index - 1] === '-') continue;
                if (Number.isInteger(num) && SPACING_TOKEN[num]) {
                    edits.push({ start: vs + p.index, end: vs + p.index + p[0].length, text: `var(${SPACING_TOKEN[num]})` });
                    stats.spacing++;
                }
            }
        }

        // 2) 字号：仅当整值是标准档位
        if (prop.toLowerCase() === 'font-size') {
            const mm = value.match(/^(\d+(?:\.\d+)?)px$/);
            if (mm && FONT_TOKEN[Number(mm[1])]) {
                edits.push({ start: vs, end: ve, text: `var(${FONT_TOKEN[Number(mm[1])]})` });
                stats.font++;
            }
        }

        // 3) 主题色：已知 hex，大小写不敏感
        if (COLOR_PROPS.test(prop) || prop.startsWith('border-') || prop === 'background') {
            for (const [hex, token] of Object.entries(COLOR_TOKEN)) {
                const re = new RegExp(hex, 'gi');
                let p;
                while ((p = re.exec(value))) {
                    edits.push({ start: vs + p.index, end: vs + p.index + p[0].length, text: `var(${token})` });
                    stats.color++;
                }
            }
        }
    }

    if (!edits.length) return css;
    // 去重（同一位置可能被多次匹配）
    const seen = new Set();
    const unique = edits.filter((e) => {
        const k = `${e.start}:${e.end}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }).sort((a, b) => b.start - a.start);
    let out = css;
    for (const e of unique) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    console.log(`  ${file}: ${unique.length} edits`);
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
        out = tokenizeCss(src, rel);
    } else {
        out = src.replace(/<style(?:\s+[^>]*)?>([\s\S]*?)<\/style>/gi, (whole, css) => {
            const next = tokenizeCss(css, rel);
            return whole.replace(css, next);
        });
    }

    if (out !== src) {
        stats.files++;
        if (APPLY) fs.writeFileSync(file, out);
    }
}

console.log(`\n${APPLY ? '已写入' : '预演'}：${stats.files} 个文件，间距 ${stats.spacing} 处，字号 ${stats.font} 处，主题色 ${stats.color} 处`);
if (!APPLY) console.log('确认无误后加 --apply 写入。');
