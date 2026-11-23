/**
 * 行为快照（只打印，不断言）
 *
 *   cd code/backend && node scripts/snapshot.js
 *
 * 用途：验证文档里写的"行为"和代码实际跑出来的"行为"是否一致。
 * 单元测试断言的是"应该怎样"，这个脚本展示"实际怎样" —— 二者对照着看。
 *
 * 不依赖数据库，纯内存调用。
 */

const C = { d: '\x1b[90m', b: '\x1b[1m', g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[0m' };
const head = (t) => console.log(`\n${C.b}${t}${C.r}`);
const kv = (k, v) => console.log(`  ${k.padEnd(26)} ${C.g}${JSON.stringify(v)}${C.r}`);

/* ---------- DFA 敏感词 ---------- */
const { dfa } = require('../src/utils/dfa');
const guard = require('../src/services/guard.service');

head('DFA 敏感词机');
dfa.rebuild([
    { word: '难吃', level: 1 },
    { word: '难吃死了', level: 3 },
    { word: '傻逼', level: 2 },
    { word: 'spam', level: 3 },
]);
for (const text of ['这家太难吃了', '难吃死了', '傻逼商家', '这是 SPAM 内容', '难吃又傻逼', '正常评价']) {
    const r = dfa.scan(text);
    console.log(`  ${C.d}输入${C.r} ${JSON.stringify(text)}`);
    kv('  → masked', r.masked);
    kv('  → hits', r.hits.map((h) => `${h.word}(${h.level})`));
    kv('  → maxLevel', r.maxLevel);
}

head('机审分流（guard.moderate）');
for (const text of ['正常评价', '有点难吃', '傻逼商家', '难吃又傻逼']) {
    const r = guard.moderate({ content: text });
    kv(JSON.stringify(text), { status: r.status, reason: r.reason || '(空)' });
}
console.log(`  ${C.d}status 0 = 直接发布（可能是打码后发布）/ 1 = 转人工${C.r}`);

/* ---------- 参数校验 ---------- */
const V = require('../src/utils/validate');
head('参数校验');
for (const v of [1, 5, 0, 6, 3.5, '3', 'abc', null]) {
    let out;
    try { out = `通过 → ${V.assert_star(v, '口味')}`; }
    catch (e) { out = `拒绝(HTTP ${e.status}) → ${e.message}`; }
    kv(`assert_star(${JSON.stringify(v)})`, out);
}
for (const v of [1, 3, 0, -1, 'abc', null]) {
    kv(`page_int(${JSON.stringify(v)}, 1)`, V.page_int(v, 1));
}

/* ---------- 业务码 ---------- */
const { err } = require('../src/utils/api-error');
head('业务码 → HTTP 码映射');
for (const name of ['invalid', 'unauthorized', 'forbidden', 'banned', 'not_found', 'conflict', 'too_many', 'unavailable']) {
    const e = err[name]();
    kv(`err.${name}()`, { http: e.status, biz: e.biz, msg: e.message });
}

/* ---------- 密钥加解密 ---------- */
const { encrypt_secret, decrypt_secret } = require('../src/utils/secret-box');
head('密钥保险箱（AES-256-GCM）');
const plain = 'sk-demo-key-123456';
const cipher = encrypt_secret(plain);
kv('明文', plain);
kv('密文(base64)', cipher.slice(0, 40) + '…');
kv('密文长度', cipher.length);
kv('解密还原', decrypt_secret(cipher) === plain ? '✓ 与明文一致' : '✗ 不一致！');
const again = encrypt_secret(plain);
kv('两次加密是否相同', cipher === again ? '✗ 相同（IV 未随机）' : '✓ 不同（随机 IV）');

const buf = Buffer.from(cipher, 'base64');
buf[12] ^= 0xff;
kv('破坏 authTag 后解密', JSON.stringify(decrypt_secret(buf.toString('base64'))) + ' ← 应为空串');
kv('解密空值', JSON.stringify(decrypt_secret('')));
kv('解密过短串', JSON.stringify(decrypt_secret('abc')));

/* ---------- 关键常量 ---------- */
const config = require('../src/config');
head('可调常量（config.js）');
const N = config.numbers;
for (const [k, v] of Object.entries({
    '评价发布 上限/时': N.REVIEW_PER_H,
    '投票 上限/时': N.VOTE_PER_H,
    'AI 提问 上限/时': N.AI_PER_H,
    '上传 上限/时': N.UPLOAD_PER_H,
    '点位提交 上限/时': N.POINT_SUBMIT_PER_H,
    '单图大小上限': `${(N.UPLOAD_MAX_BYTES / 1024 / 1024).toFixed(0)} MB`,
    '收藏分组上限': N.FAVORITE_GROUP_MAX,
    '草稿上限': N.DRAFT_MAX,
    '高分口碑样本门槛': N.MIN_SAMPLES,
})) kv(k, v);

head('头衔档位（contrib 分）');
for (const t of N.TITLE_TIERS) kv(`≥ ${t.min}`, t.name);

head('成长任务目标');
for (const [k, v] of Object.entries(N.GROWTH_TARGETS)) {
    const name = { 1: '打卡', 2: '点评', 3: '喂食', 4: '收藏', 5: '互动', 6: '分享' }[k] || k;
    kv(name, `${v} 次`);
}

console.log(`\n${C.y}以上全部是代码实际跑出来的值。${C.r}`);
console.log(`${C.d}如果和「开发文档」里写的不一致，以这里的输出为准，并回头修正文档。${C.r}\n`);
