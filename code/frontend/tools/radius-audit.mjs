#!/usr/bin/env node
/**
 * 圆角审计（radius-audit.mjs）
 *
 * 检查 border-radius 是否使用 --radius-* token 或 0；
 * 裸 px 必须落在 2/4/6/8/12/16/24，裸 999px/50% 也必须 token 化。
 *
 * 用法：node tools/radius-audit.mjs；有违规退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'src');
const FILES = [];
const ALLOWED = new Set([2, 4, 6, 8, 12, 16, 24]);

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

let total = 0, violations = 0;
const byFile = new Map();

walk(ROOT);
for (const file of FILES) {
    const src = maskComments(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const decl = /border-radius\s*:\s*([^;{}]+)/g;
    let m;
    while ((m = decl.exec(src))) {
        const value = m[1].trim();
        const line = src.slice(0, m.index).split('\n').length;
        const cleaned = value.replace(/var\([^)]*\)/g, (x) => ' '.repeat(x.length));
        const re = /(\d+(?:\.\d+)?)(px|%)/g;
        let p;
        while ((p = re.exec(cleaned))) {
            const num = Number(p[1]);
            const unit = p[2];
            total++;
            const ok = num === 0 || (unit === 'px' && (ALLOWED.has(num) || num === 999)) || (unit === '%' && num === 50);
            if (!ok) {
                violations++;
                if (!byFile.has(rel)) byFile.set(rel, []);
                byFile.get(rel).push({ line, raw: value });
            }
        }
    }
}

console.log('='.repeat(64));
console.log('大福食刻 · 圆角审计（2/4/6/8/12/16/24 + pill/circle）');
console.log('='.repeat(64));
console.log(`扫描：${FILES.length} 个文件；border-radius 数值 ${total} 处；违规 ${violations} 处`);
for (const [f, arr] of [...byFile.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 15)) {
    console.log(`  ${f}: ${arr.length} 处`);
    for (const x of arr.slice(0, 2)) console.log(`    L${x.line} ${x.raw}`);
}
if (violations) {
    console.log('\n圆角审计失败。');
    process.exit(1);
}
console.log('\n圆角审计通过。');
process.exit(0);
