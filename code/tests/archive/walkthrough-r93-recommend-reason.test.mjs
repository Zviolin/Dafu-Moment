/**
 * r93 走查：T-23 推荐理由字段（AC16）
 * 运行：node tests/walkthrough-r93-recommend-reason.test.mjs
 * 前置：后端 DEBUG=true；MySQL dafu-mysql / 库 dafu
 *
 * 覆盖（7 条）：
 * R1 未登录可读，返回 { top, forYou }
 * R2 top 卡片 9 个字段齐全
 * R3 top 理由为 top_score 且文案含「条真实评价，均分」
 * R4 top 按 avgScore 倒序
 * R5 无收藏用户 forYou 走 hot_fallback，文案「近期人气第 N」
 * R6 命中偏好品类 ≥3 → forYou 为 pref_category，文案「你收藏过「…」类」
 * R7 hot 回退按 reviewCount 倒序
 *
 * 幂等：账号带时间后缀，收尾清理收藏与账号
 */
import { execSync } from 'child_process';

const BASE = process.env.LB_BASE || 'http://localhost:3000';
const API = `${BASE}/api`;
const SUF = String(Date.now()).slice(-8);
const USER = `r93_${SUF}`;
const PWD = '123456';

let pass = 0;
let fail = 0;

/**
 * 断言
 */
function assert(cond, name, extra = '') {
    if (cond) { pass++; console.log(`  [PASS] ${name}${extra ? ' | ' + extra : ''}`); }
    else { fail++; console.log(`  [FAIL] ${name}${extra ? ' | ' + extra : ''}`); }
}

/**
 * 数据库直连执行
 */
function db(q) {
    const one = q.replace(/\s+/g, ' ').trim();
    return execSync(
        `docker exec dafu-mysql mysql -uroot -pdafu_root_2026 --default-character-set=utf8mb4 -N -B -e "USE dafu; ${one}"`,
        { stdio: 'pipe' }
    ).toString().trim();
}

/**
 * 通用请求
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
 * 取验证码（DEBUG）
 */
async function captcha() {
    const r = await req('GET', '/auth/captcha', null);
    const d = r.json && r.json.data;
    if (!d || !d.debugCode) throw new Error('验证码无 debugCode（需后端 DEBUG=true）');
    return { captchaId: d.captchaId, captchaCode: d.debugCode };
}

/**
 * 建临时账号并登录
 */
async function make_user() {
    db(`INSERT INTO user (username, password, nickname, role, created_at)
        SELECT '${USER}', password, 'r93test', 0, NOW() FROM user WHERE username = 'linfoodie'
        AND NOT EXISTS (SELECT 1 FROM user WHERE username = '${USER}');`);
    const id = Number(db(`SELECT id FROM user WHERE username = '${USER}' LIMIT 1;`));
    try {
        execSync('docker exec dafu-redis redis-cli EVAL "local ks=redis.call(\'keys\',\'rl:login:*\'); for i,k in ipairs(ks) do redis.call(\'del\',k) end; return #ks" 0', { stdio: 'pipe' });
    } catch { /* 跳过 */ }
    const r = await req('POST', '/auth/login', null, {
        username: USER, password: PWD, ...(await captcha()),
    });
    return { id, token: r.json && r.json.data && r.json.data.token };
}

/**
 * 清理
 */
function cleanup(uid) {
    try {
        db(`DELETE FROM favorite WHERE user_id = ${uid};
            DELETE FROM user WHERE id = ${uid};`);
    } catch { /* 清理失败不覆盖断言 */ }
}

async function main() {
    console.log(`\n=== r93 · T-23 推荐理由  BASE=${API} ===\n`);

    const anon = await req('GET', '/recommendations', null);
    const top = (anon.json.data && anon.json.data.top) || [];
    const forYou0 = (anon.json.data && anon.json.data.forYou) || [];
    assert(anon.status === 200 && Array.isArray(top) && Array.isArray(forYou0),
        'R1 未登录可读，返回 top/forYou');

    const FIELDS = ['subjectType', 'subjectId', 'name', 'subtitle', 'cover', 'avgScore', 'reviewCount', 'reasonCode', 'reason'];
    const first = top[0] || {};
    assert(FIELDS.every((k) => Object.prototype.hasOwnProperty.call(first, k)),
        'R2 top 卡片 9 字段齐全', Object.keys(first).join(','));

    assert(first.reasonCode === 'top_score' && /条真实评价，均分/.test(first.reason || ''),
        'R3 top 理由 top_score 文案', `${first.reasonCode} | ${first.reason}`);

    const topDesc = top.every((x, i) => i === 0 || top[i - 1].avgScore >= x.avgScore);
    assert(topDesc && top.length > 0, 'R4 top 按 avgScore 倒序', `len=${top.length}`);

    const user = await make_user();
    const mine = await req('GET', '/recommendations', user.token);
    const forYou = (mine.json.data && mine.json.data.forYou) || [];
    assert(!!user.token && forYou.length > 0
        && forYou.every((x) => x.reasonCode === 'hot_fallback')
        && forYou.every((x) => /近期人气第\s*\d+/.test(x.reason || '')),
    'R5 无收藏走 hot_fallback', JSON.stringify(forYou.slice(0, 2)));

    const hotDesc = forYou.every((x, i) => i === 0 || forYou[i - 1].reviewCount >= x.reviewCount);
    assert(hotDesc, 'R7 hot 回退按 reviewCount 倒序');

    db(`INSERT INTO favorite (user_id, subject_type, subject_id, list_type)
        SELECT ${user.id}, 1, s.id, 0
        FROM station s
        WHERE s.status < 2
          AND s.category = (
              SELECT s2.category FROM station s2
              JOIN review_summary sm2 ON sm2.subject_type = 1 AND sm2.subject_id = s2.id
              WHERE s2.status < 2 AND sm2.review_count > 0
              GROUP BY s2.category HAVING COUNT(*) >= 3
              ORDER BY COUNT(*) DESC LIMIT 1)
          AND EXISTS (SELECT 1 FROM review_summary sm
                      WHERE sm.subject_type = 1 AND sm.subject_id = s.id AND sm.review_count > 0)
        LIMIT 3;`);
    const mine2 = await req('GET', '/recommendations', user.token);
    const pref = (mine2.json.data && mine2.json.data.forYou) || [];
    assert(pref.length >= 3 && pref.every((x) => x.reasonCode === 'pref_category')
        && pref.every((x) => /^你收藏过「.+」类$/.test(x.reason || '')),
    'R6 命中偏好品类 → pref_category', JSON.stringify(pref.slice(0, 2)));

    console.log(`\n=== r93 结果：${pass} 通过 / ${fail} 失败 ===`);
    cleanup(user.id);
    process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
