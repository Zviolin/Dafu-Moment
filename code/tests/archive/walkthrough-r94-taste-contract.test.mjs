/**
 * T-12 口味画像三端点契约断言（r94，D4-C 收尾）
 *
 * 运行：node code/tests/walkthrough-r94-taste-contract.test.mjs [BASE_URL]
 * 默认 BASE_URL = http://localhost:3000
 *
 * 覆盖：
 *   1. 未登录访问画像 → 401
 *   2. 样本不足：authorized/enough/sample_count/profile 口径；非法 MBTI 仍 422（B4 回归）
 *   3. 样本充足：refresh 落库 persisted=true、mbti_code 保存、GET 回读一致
 *   4. DELETE 后 persisted=false（B3 回归），软删后可再次 refresh 复活
 *   5. 用户隔离：?userId 参数不生效
 */

const BASE = process.argv[2] || 'http://localhost:3000';
let pass = 0, fail = 0;

function assert(label, cond, detail = '') {
    if (cond) { pass++; console.log(`  ✅ ${label}`); }
    else { fail++; console.log(`  ❌ ${label} ${detail}`); }
}

async function req(method, path, token, body) {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
}

async function login(username, password) {
    const cap = await req('GET', '/api/auth/captcha');
    const c = cap.data?.data || {};
    const r = await req('POST', '/api/auth/login', null, {
        username,
        password,
        captchaId: c.captchaId,
        captchaCode: c.debugCode,
    });
    assert(`登录 ${username}`, r.status === 200 && r.data?.data?.token, JSON.stringify(r.data));
    return r.data?.data?.token;
}

async function main() {
    console.log(`\n=== T-12 口味画像契约断言（r94）  BASE=${BASE} ===\n`);

    // ── 1. 未登录 ──
    console.log('── 鉴权 ──');
    const anon = await req('GET', '/api/me/taste-profile');
    assert('未登录访问画像 → 401', anon.status === 401, `status=${anon.status}`);

    // ── 2. 样本不足（admin：0 条行为） ──
    console.log('\n── 样本不足分支 ──');
    const emptyToken = await login('admin', 'admin123');
    const empty = await req('GET', '/api/me/taste-profile', emptyToken);
    const ed = empty.data?.data || {};
    assert('样本不足 GET → 200', empty.status === 200, JSON.stringify(empty.data));
    assert('authorized=true', ed.authorized === true);
    assert('enough=false', ed.enough === false);
    assert('sample_count=0', Number(ed.sample_count) === 0, `sample_count=${ed.sample_count}`);
    assert('profile=null', ed.profile === null);
    assert('dimensions=[]', Array.isArray(ed.dimensions) && ed.dimensions.length === 0);

    const badEmpty = await req('POST', '/api/me/taste-profile/refresh', emptyToken, { mbtiCode: 'ABC' });
    assert('样本不足 + 非法 MBTI → 422（B4 回归）', badEmpty.status === 422, `status=${badEmpty.status}`);

    const validEmpty = await req('POST', '/api/me/taste-profile/refresh', emptyToken, { mbtiCode: 'ENFP' });
    assert('样本不足 + 合法 MBTI → 200 且不落库',
        validEmpty.status === 200 && validEmpty.data?.data?.persisted !== true,
        JSON.stringify(validEmpty.data));

    // ── 3. 样本充足（linfoodie：50 条评价 + 3 条收藏） ──
    console.log('\n── 样本充足分支（linfoodie） ──');
    const token = await login('linfoodie', '123456');
    const g1 = await req('GET', '/api/me/taste-profile', token);
    const d1 = g1.data?.data || {};
    assert('GET 画像 → 200', g1.status === 200, JSON.stringify(g1.data));
    assert('authorized=true', d1.authorized === true);
    assert('enough=true', d1.enough === true);
    assert('sample_count ≥ min_samples',
        Number(d1.sample_count) >= Number(d1.min_samples),
        `sample_count=${d1.sample_count}, min=${d1.min_samples}`);
    assert('五维展示数组', Array.isArray(d1.dimensions) && d1.dimensions.length === 5);
    assert('画像字段齐全',
        d1.profile && ['spice_level', 'taste_style', 'spend_tendency', 'common_scene', 'queue_tolerance']
            .every((k) => d1.profile[k] !== undefined));

    const bad = await req('POST', '/api/me/taste-profile/refresh', token, { mbtiCode: 'ABCDE' });
    assert('样本充足 + 非法 MBTI → 422（B4 回归）', bad.status === 422, `status=${bad.status}`);

    const ref = await req('POST', '/api/me/taste-profile/refresh', token, { mbtiCode: 'ENFP' });
    const rd = ref.data?.data || {};
    assert('refresh → 200 且 persisted=true（落库）',
        ref.status === 200 && rd.persisted === true, JSON.stringify(ref.data));
    assert('refresh 保存 mbti_code=ENFP', rd.profile?.mbti_code === 'ENFP');

    const g2 = await req('GET', '/api/me/taste-profile', token);
    assert('GET 回读 persisted=true',
        g2.data?.data?.persisted === true, JSON.stringify(g2.data));
    assert('GET 回读 mbti_code=ENFP', g2.data?.data?.profile?.mbti_code === 'ENFP');

    // ── 4. DELETE 语义（B3 回归） ──
    console.log('\n── DELETE 与软删复活 ──');
    const del = await req('DELETE', '/api/me/taste-profile', token);
    const dd = del.data?.data || {};
    assert('DELETE → 200', del.status === 200, JSON.stringify(del.data));
    assert('DELETE 返回 deleted ≥ 1', Number(dd.deleted) >= 1, `deleted=${dd.deleted}`);
    assert('DELETE 后 persisted=false（B3 回归）', dd.persisted === false, `persisted=${dd.persisted}`);

    const g3 = await req('GET', '/api/me/taste-profile', token);
    assert('DELETE 后 GET persisted=false', g3.data?.data?.persisted === false);

    const rev = await req('POST', '/api/me/taste-profile/refresh', token, { mbtiCode: 'ENFP' });
    assert('软删后可再次 refresh 复活（persisted=true）',
        rev.status === 200 && rev.data?.data?.persisted === true, JSON.stringify(rev.data));

    // ── 5. 用户隔离 ──
    console.log('\n── 用户隔离 ──');
    const otherToken = await login('zhangwl', '123456');
    const o1 = await req('GET', '/api/me/taste-profile?userId=5', otherToken);
    const o2 = await req('GET', '/api/me/taste-profile', otherToken);
    assert('?userId 参数不改变结果（只取登录用户）',
        o1.status === 200 && o2.status === 200 &&
        o1.data?.data?.sample_count === o2.data?.data?.sample_count,
        `${o1.data?.data?.sample_count} vs ${o2.data?.data?.sample_count}`);

    // ── 清理测试残留 ──
    const cleanup = await req('DELETE', '/api/me/taste-profile', token);
    assert('清理：linfoodie 画像已删除',
        cleanup.status === 200 && cleanup.data?.data?.persisted === false,
        JSON.stringify(cleanup.data));

    console.log(`\n=== 断言结果：${pass} 通过 / ${fail} 失败 ===`);
    process.exitCode = fail > 0 ? 1 : 0;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
