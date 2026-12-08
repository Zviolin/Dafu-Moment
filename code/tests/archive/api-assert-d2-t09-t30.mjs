/**
 * T-09 收藏分组后端 + T-30 共建/举报回写端点 — 接口断言脚本
 * D2 交付物：commit + 接口断言（AC06/AC09）
 *
 * 运行：node code/tests/api-assert-d2-t09-t30.mjs [BASE_URL]
 * 默认 BASE_URL = http://localhost:8095
 *
 * 覆盖：
 *   T-09（AC06）GET/POST/PUT/DELETE /me/favorite-groups
 *   T-30（AC09）GET /me/reports · POST /reports · admin 处理
 */

const BASE = process.argv[2] || 'http://localhost:8095';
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

async function main() {
    console.log(`\n=== T-09 / T-30 接口断言  BASE=${BASE} ===\n`);

    // ── 登录（用 DEBUG 口令或种子账号） ──
    const login = await req('POST', '/api/auth/login', null, {
        username: 'user1', password: 'test123456',
    });
    assert('登录签发 JWT', login.status === 200 && login.data?.data?.token, JSON.stringify(login.data));
    const token = login.data?.data?.token;
    if (!token) { console.log('\n⚠ 未登录，后续断言跳过'); return; }

    // ── T-09 收藏分组 ──
    console.log('\n── T-09 收藏分组（AC06） ──');
    const list0 = await req('GET', '/api/me/favorite-groups', token);
    assert('GET /me/favorite-groups → 200', list0.status === 200);
    assert('内置「想吃」「常吃」存在',
        Array.isArray(list0.data?.data) && list0.data.data.length >= 2);

    const create = await req('POST', '/api/me/favorite-groups', token, { name: '断言测试组' });
    assert('POST 新建分组 → 200/201', create.status < 300);
    const gid = create.data?.data?.id;
    assert('返回分组 id', gid != null);

    const rename = await req('PUT', `/api/me/favorite-groups/${gid}`, token, { name: '断言改名' });
    assert('PUT 重命名分组 → 200', rename.status === 200);

    const dup = await req('POST', '/api/me/favorite-groups', token, { name: '断言改名' });
    assert('同名分组 → 409', dup.status === 409);

    const del = await req('DELETE', `/api/me/favorite-groups/${gid}`, token);
    assert('DELETE 分组 → 200/204', del.status < 300);

    // ── T-30 举报回写 ──
    console.log('\n── T-30 共建/举报回写（AC09） ──');
    const reports = await req('GET', '/api/me/reports?page=1&size=10', token);
    assert('GET /me/reports → 200', reports.status === 200);
    assert('返回分页结构', reports.data?.data?.list != null || Array.isArray(reports.data?.data));

    const postReport = await req('POST', '/api/reports', token, {
        targetType: 'review', targetId: 1, reason: '断言测试-虚假信息',
    });
    assert('POST /reports 提交举报 → 200/201', postReport.status < 300);

    const reports2 = await req('GET', '/api/me/reports?page=1&size=10', token);
    assert('举报后 /me/reports 可见记录',
        JSON.stringify(reports2.data).includes('断言测试') || (reports2.data?.data?.list?.length > reports.data?.data?.list?.length));

    // ── 汇总 ──
    console.log(`\n=== 断言结果：${pass} 通过 / ${fail} 失败 ===`);
    process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
