/**
 * r90 走查：T-12 五维口味画像三端点（AC17）
 * 运行：node tests/walkthrough-r90-taste-profile.test.mjs
 * 前置：后端 DEBUG=true（验证码回显 debugCode）；MySQL 容器 dafu-mysql / 库 dafu
 *
 * 覆盖（12 条）：
 * T1 未登录读取 → 401
 * T2 临时账号登录成功
 * T3 无样本时返回缺省态（authorized=true / enough=false / profile=null）
 * T4 样本不足有可读提示
 * T5 MBTI 非法 → 422
 * T6 关闭行为分析授权 → authorized=false，不出画像
 * T7 恢复授权 → authorized=true
 * T8 造 5 条收藏样本 → enough=true
 * T9 refresh 落库并保存 MBTI
 * T10 五维 dimensions 齐全且标签正确
 * T11 DELETE 软删 → persisted=false
 * T12 再次 refresh 复活 → persisted=true
 *
 * 幂等：账号带时间后缀，收尾清理本次造数与账号
 */
import { execSync } from 'child_process';

const BASE = process.env.LB_BASE || 'http://localhost:3000';
const API = `${BASE}/api`;
const SUF = String(Date.now()).slice(-8);
const USER = `r90_${SUF}`;
const PWD = '123456';

let pass = 0;
let fail = 0;

/**
 * 断言
 * @param {boolean} cond
 * @param {string} name
 * @param {string} [extra]
 */
function assert(cond, name, extra = '') {
    if (cond) { pass++; console.log(`  [PASS] ${name}${extra ? ' | ' + extra : ''}`); }
    else { fail++; console.log(`  [FAIL] ${name}${extra ? ' | ' + extra : ''}`); }
}

/**
 * 数据库直连执行
 * @param {string} q
 * @returns {string}
 */
function db(q) {
    const one = q.replace(/\s+/g, ' ').trim();
    return execSync(
        `docker exec dafu-mysql mysql -uroot -pdafu_root_2026 --default-character-set=utf8mb4 -N -B -e "USE dafu; ${one}"`,
        { stdio: 'pipe' }
    ).toString().trim();
}

/**
 * 清空登录限流窗口
 */
function flush_login_rl() {
    try {
        execSync('docker exec dafu-redis redis-cli EVAL "local ks=redis.call(\'keys\',\'rl:login:*\'); for i,k in ipairs(ks) do redis.call(\'del\',k) end; return #ks" 0', { stdio: 'pipe' });
    } catch { /* Redis 不可用则跳过 */ }
}

/**
 * 通用请求
 * @param {string} method
 * @param {string} path
 * @param {string|null} token
 * @param {Object} [body]
 */
async function req(method, path, token, body) {
    const res = await fetch(`${API}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
}

/**
 * 取验证码（DEBUG 通道）
 */
async function captcha() {
    const r = await req('GET', '/auth/captcha', null);
    const d = r.json && r.json.data;
    if (!d || !d.debugCode) throw new Error('验证码无 debugCode（需后端 DEBUG=true）');
    return { captchaId: d.captchaId, captchaCode: d.debugCode };
}

/**
 * 登录临时账号
 */
async function login() {
    flush_login_rl();
    const r = await req('POST', '/auth/login', null, {
        username: USER, password: PWD, ...(await captcha()),
    });
    return r.json && r.json.data && r.json.data.token;
}

/**
 * 确保临时账号存在（复制种子账号口令哈希，避开注册限流）
 */
function ensure_user() {
    db(`INSERT INTO user (username, password, nickname, role, created_at)
        SELECT '${USER}', password, 'r90test', 0, NOW() FROM user WHERE username = 'linfoodie'
        AND NOT EXISTS (SELECT 1 FROM user WHERE username = '${USER}');`);
    return Number(db(`SELECT id FROM user WHERE username = '${USER}' LIMIT 1;`));
}

/**
 * 清理本次造数与账号
 * @param {number} uid
 */
function cleanup(uid) {
    try {
        db(`DELETE FROM favorite WHERE user_id = ${uid};
            DELETE FROM taste_profile WHERE user_id = ${uid};
            DELETE FROM privacy_setting WHERE user_id = ${uid};
            DELETE FROM user WHERE id = ${uid};`);
    } catch { /* 清理失败不覆盖断言结果 */ }
}

async function main() {
    console.log(`\n=== r90 · T-12 口味画像  BASE=${API} ===\n`);
    const uid = ensure_user();

    const anon = await req('GET', '/me/taste-profile', null);
    assert(anon.status === 401, 'T1 未登录读取 → 401', `status=${anon.status}`);

    const token = await login();
    assert(!!token, 'T2 临时账号登录成功');
    if (!token) { cleanup(uid); process.exit(1); }

    const empty = await req('GET', '/me/taste-profile', token);
    assert(empty.status === 200 && empty.json.data.authorized === true
        && empty.json.data.enough === false && empty.json.data.profile === null,
    'T3 无样本返回缺省态', JSON.stringify(empty.json.data));

    assert(!!(empty.json.data.message && empty.json.data.message.length > 0),
        'T4 样本不足有可读提示', empty.json.data.message);

    const badMbti = await req('POST', '/me/taste-profile/refresh', token, { mbtiCode: 'AB' });
    assert(badMbti.status === 422, 'T5 MBTI 非法 → 422', `status=${badMbti.status}`);

    await req('PUT', '/me/privacy', token, { behavior_analysis_allowed: 0 });
    const off = await req('GET', '/me/taste-profile', token);
    assert(off.json.data.authorized === false && off.json.data.profile === null,
        'T6 关闭行为分析 → 不出画像', JSON.stringify(off.json.data));

    await req('PUT', '/me/privacy', token, { behavior_analysis_allowed: 1 });
    const on = await req('GET', '/me/taste-profile', token);
    assert(on.json.data.authorized === true, 'T7 恢复授权 → authorized=true');

    db(`INSERT INTO favorite (user_id, subject_type, subject_id, list_type)
        SELECT ${uid}, 0, id, 0 FROM dish WHERE status = 0 ORDER BY id LIMIT 5;`);
    const enough = await req('GET', '/me/taste-profile', token);
    assert(enough.json.data.enough === true && enough.json.data.sample_count >= 5,
        'T8 5 条收藏样本 → enough=true', `sample_count=${enough.json.data.sample_count}`);

    const refresh = await req('POST', '/me/taste-profile/refresh', token, { mbtiCode: 'ENFP' });
    assert(refresh.status === 200 && refresh.json.data.persisted === true
        && refresh.json.data.profile && refresh.json.data.profile.mbti_code === 'ENFP',
    'T9 refresh 落库并保存 MBTI', JSON.stringify(refresh.json.data.profile));

    const got = await req('GET', '/me/taste-profile', token);
    const dims = got.json.data.dimensions || [];
    const labels = dims.map((d) => d.label).join('/');
    assert(dims.length === 5 && labels === '辣度偏好/口味风格/消费倾向/常见场景/排队接受度',
        'T10 五维 dimensions 与标签', labels);

    const del = await req('DELETE', '/me/taste-profile', token);
    const afterDel = await req('GET', '/me/taste-profile', token);
    assert(del.json.data.deleted >= 1 && del.json.data.persisted === false
        && afterDel.json.data.persisted === false,
    'T11 DELETE 软删 → persisted=false', JSON.stringify(del.json.data));

    const revive = await req('POST', '/me/taste-profile/refresh', token, {});
    assert(revive.json.data.persisted === true, 'T12 再次 refresh 复活 → persisted=true');

    console.log(`\n=== r90 结果：${pass} 通过 / ${fail} 失败 ===`);
    cleanup(uid);
    process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
