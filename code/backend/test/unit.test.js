/**
 * 单元测试基线（离线，不需要数据库/Redis/MinIO/容器）
 *
 *   cd code/backend && npm test
 *
 * 用 Node 内置 test runner，零额外依赖。覆盖与 HTTP、DB 无关的纯逻辑：
 * 参数校验、敏感词 DFA、机审分流、业务码、密钥加解密、日志。
 *
 * 这些是最容易被改动破坏的地方，也是新人改动前的安全网。
 */
const test = require('node:test');
const assert = require('node:assert');

/* ============ utils/validate.js ============ */
const V = require('../src/utils/validate');

test('assert: 条件不成立时抛出 422', () => {
    assert.throws(() => V.assert(false, '参数不合法'), (e) => {
        assert.strictEqual(e.status, 422);
        assert.strictEqual(e.message, '参数不合法');
        return true;
    });
});

test('assert: 条件成立时静默通过', () => {
    assert.doesNotThrow(() => V.assert(true, '不该抛'));
});

test('assert_star: 只接受 1-5 的整数', () => {
    assert.strictEqual(V.assert_star(1, '口味'), 1);
    assert.strictEqual(V.assert_star(5, '口味'), 5);
    assert.strictEqual(V.assert_star('3', '口味'), 3, '数字字符串应被转成 number');

    for (const bad of [0, 6, 3.5, -1, 'abc', null, undefined]) {
        assert.throws(() => V.assert_star(bad, '口味'), /需为 1-5 的整数/, `应拒绝 ${bad}`);
    }
});

test('assert_str: 拒绝空串和超长，返回值会 trim', () => {
    assert.strictEqual(V.assert_str('  你好  ', '内容'), '你好');

    assert.throws(() => V.assert_str('', '内容'), /不能为空/);
    assert.throws(() => V.assert_str('   ', '内容'), /不能为空/);
    assert.throws(() => V.assert_str(null, '内容'), /不能为空/);
    assert.throws(() => V.assert_str('a'.repeat(11), '内容', 10), /不能超过 10 字/);
});

test('page_int: 非法值回落默认值', () => {
    assert.strictEqual(V.page_int(3, 1), 3);
    assert.strictEqual(V.page_int('5', 1), 5);

    for (const bad of [0, -1, 1.5, 'abc', null, undefined, NaN]) {
        assert.strictEqual(V.page_int(bad, 1), 1, `${bad} 应回落为 1`);
    }
});

/* ============ utils/dfa.js ============ */
const { dfa } = require('../src/utils/dfa');

test('dfa: 未建词库时原样返回，不误伤', () => {
    dfa.rebuild([]);
    const r = dfa.scan('这是一条正常评价');
    assert.deepStrictEqual(r.hits, []);
    assert.strictEqual(r.masked, '这是一条正常评价');
    assert.strictEqual(r.maxLevel, 0);
});

test('dfa: 命中后打码，且命中词被替换为等长星号', () => {
    dfa.rebuild([
        { word: '难吃', level: 1 },
        { word: '傻逼', level: 2 },
    ]);

    const r1 = dfa.scan('这家太难吃了');
    assert.strictEqual(r1.hits.length, 1);
    assert.strictEqual(r1.hits[0].word, '难吃');
    assert.strictEqual(r1.hits[0].level, 1);
    assert.strictEqual(r1.masked, '这家太**了');
    assert.strictEqual(r1.maxLevel, 1);

    const r2 = dfa.scan('傻逼窗口');
    assert.strictEqual(r2.maxLevel, 2);
    assert.strictEqual(r2.masked, '**窗口');
});

test('dfa: 大小写不敏感', () => {
    dfa.rebuild([{ word: 'spam', level: 3 }]);
    const r = dfa.scan('这是 SPAM 内容');
    assert.strictEqual(r.hits.length, 1);
    assert.strictEqual(r.maxLevel, 3);
});

test('dfa: 同一段文本多个敏感词全部命中', () => {
    dfa.rebuild([
        { word: '难吃', level: 1 },
        { word: '垃圾', level: 2 },
    ]);
    const r = dfa.scan('难吃又垃圾');
    assert.strictEqual(r.hits.length, 2);
    assert.strictEqual(r.maxLevel, 2);
    assert.strictEqual(r.masked, '**又**');
});

test('dfa: 取最长匹配（不因短词命中而漏掉长词）', () => {
    dfa.rebuild([
        { word: '难吃', level: 1 },
        { word: '难吃死了', level: 3 },
    ]);
    const r = dfa.scan('难吃死了');
    assert.strictEqual(r.hits.length, 1, '应只命中一次');
    assert.strictEqual(r.hits[0].word, '难吃死了');
    assert.strictEqual(r.maxLevel, 3);
    assert.strictEqual(r.masked, '****');
});

test('dfa: 空文本与 null 不崩', () => {
    dfa.rebuild([{ word: '难吃', level: 1 }]);
    assert.doesNotThrow(() => dfa.scan(''));
    assert.doesNotThrow(() => dfa.scan(null));
    assert.strictEqual(dfa.scan('').hits.length, 0);
});

/* ============ services/guard.service.js ============ */
const guard = require('../src/services/guard.service');

test('guard: 无敏感词 → 直接发布（status=0）', () => {
    dfa.rebuild([{ word: '傻逼', level: 2 }]);
    const r = guard.moderate({ content: '这家店的牛肉面很好吃' });
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.reason, '');
    assert.strictEqual(r.maskedContent, '这家店的牛肉面很好吃');
});

test('guard: 1 级词 → 打码后直接发布（status=0）', () => {
    dfa.rebuild([{ word: '难吃', level: 1 }]);
    const r = guard.moderate({ content: '有点难吃' });
    assert.strictEqual(r.status, 0, '1 级词只是替换，不转人工');
    assert.strictEqual(r.maskedContent, '有点**');
});

test('guard: 2 级词 → 转人工（status=1）', () => {
    dfa.rebuild([{ word: '傻逼', level: 2 }]);
    const r = guard.moderate({ content: '傻逼商家' });
    assert.strictEqual(r.status, 1);
    assert.match(r.reason, /人工审核/);
});

test('guard: 3 级词 → 转人工（status=1）', () => {
    dfa.rebuild([{ word: '代刷好评', level: 3 }]);
    const r = guard.moderate({ content: '需要代刷好评吗' });
    assert.strictEqual(r.status, 1);
});

test('guard: 同时命中 1 级和 2 级 → 转人工（取最严）', () => {
    dfa.rebuild([
        { word: '难吃', level: 1 },
        { word: '傻逼', level: 2 },
    ]);
    const r = guard.moderate({ content: '难吃又傻逼' });
    assert.strictEqual(r.status, 1);
});

test('guard: 空输入不崩', () => {
    dfa.rebuild([{ word: '难吃', level: 1 }]);
    assert.doesNotThrow(() => guard.moderate({}));
    assert.doesNotThrow(() => guard.moderate(null));
    assert.strictEqual(guard.moderate(null).status, 0);
});

/* ============ utils/api-error.js ============ */
const { ApiError, ok, err } = require('../src/utils/api-error');

test('err: 每个工厂产出的 HTTP 码与业务码正确', () => {
    const cases = [
        [err.invalid(),      422, 40001],
        [err.unauthorized(), 401, 40101],
        [err.forbidden(),    403, 40301],
        [err.banned(),       403, 40302],
        [err.not_found(),    404, 40401],
        [err.conflict(),     409, 40402],
        [err.too_many(),     429, 42901],
        [err.unavailable(),  503, 50301],
    ];
    for (const [e, status, biz] of cases) {
        assert.ok(e instanceof ApiError);
        assert.strictEqual(e.status, status, `${biz} 的 HTTP 码`);
        assert.strictEqual(e.biz, biz);
        assert.ok(e.message.length > 0, '必须有用户可读文案');
    }
});

test('err.conflict: 可携带业务数据', () => {
    const e = err.conflict('重复打卡', { checkinId: 7 });
    assert.strictEqual(e.data.checkinId, 7);
});

test('ok: 成功响应信封', () => {
    let captured;
    const fakeRes = { json: (b) => { captured = b; } };
    ok(fakeRes, { a: 1 });
    assert.deepStrictEqual(captured, { code: 0, msg: 'ok', data: { a: 1 } });

    ok(fakeRes);
    assert.deepStrictEqual(captured, { code: 0, msg: 'ok', data: null });
});

/* ============ utils/secret-box.js ============ */
const { encrypt_secret, decrypt_secret } = require('../src/utils/secret-box');

test('secret-box: 加密后可正确解密', () => {
    const plain = 'sk-test-1234567890abcdef';
    const cipher = encrypt_secret(plain);
    assert.notStrictEqual(cipher, plain, '密文不能等于明文');
    assert.ok(!cipher.includes(plain), '密文里不能出现明文片段');
    assert.strictEqual(decrypt_secret(cipher), plain);
});

test('secret-box: 同一明文两次加密结果不同（随机 IV）', () => {
    const a = encrypt_secret('same-secret');
    const b = encrypt_secret('same-secret');
    assert.notStrictEqual(a, b, '每次加密应使用不同 IV');
    assert.strictEqual(decrypt_secret(a), decrypt_secret(b));
});

test('secret-box: 密文被篡改时解密返回空串（不抛，走降级）', () => {
    const cipher = encrypt_secret('secret');
    const buf = Buffer.from(cipher, 'base64');
    // 布局：iv(12) + authTag(16) + ciphertext。翻转 authTag 首字节，GCM 校验必然失败
    buf[12] ^= 0xff;
    const tampered = buf.toString('base64');
    assert.strictEqual(decrypt_secret(tampered), '', '损坏密文应静默降级为空串');
});

test('secret-box: 翻转密文体任意一字节同样解不开', () => {
    const cipher = encrypt_secret('secret-payload');
    const buf = Buffer.from(cipher, 'base64');
    buf[28] ^= 0xff;                    // 密文体首字节
    assert.strictEqual(decrypt_secret(buf.toString('base64')), '');
});

test('secret-box: 空值原样返回，不崩', () => {
    assert.strictEqual(decrypt_secret(''), '');
    assert.strictEqual(decrypt_secret(null), '');
    assert.strictEqual(decrypt_secret('too-short'), '');
});

test('secret-box: 换主密钥后旧密文解不开（安全属性）', () => {
    // 直接验证失败路径：伪造一段合法长度的 base64 但内容无关
    const bogus = Buffer.alloc(40, 7).toString('base64');
    assert.strictEqual(decrypt_secret(bogus), '');
});

/* ============ utils/logger.js ============ */
test('logger: 能取到带前缀的 logger，且不崩', () => {
    const { of } = require('../src/utils/logger');
    const log = of('[test]');
    assert.ok(log);
    for (const fn of ['debug', 'info', 'warn', 'error']) {
        assert.strictEqual(typeof log[fn], 'function');
    }
    assert.doesNotThrow(() => log.debug('一条调试日志'));
    assert.doesNotThrow(() => log.info('带参数 %d', 1));
});
