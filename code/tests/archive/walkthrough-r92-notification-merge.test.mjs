/**
 * r92 走查：T-13 点赞通知合并（AC19）
 * 运行：node tests/walkthrough-r92-notification-merge.test.mjs
 * 前置：后端 DEBUG=true；MySQL dafu-mysql / 库 dafu；Redis dafu-redis
 *
 * 覆盖（9 条）：
 * N1 首次点赞产生 like 通知
 * N2 同类型 24h 内 3 次点赞合并为 1 条（mergedCount=3）
 * N3 合并组保留最新一条的标题与内容
 * N4 超过 24h 的不并入（拆成 2 组）
 * N5 unread 按原始记录数统计
 * N6 全部已读 → unread=0
 * N7 通知总开关关闭 → 不再产生
 * N8 总开关恢复 → 通知恢复产生
 * N9 列表按时间倒序且不超过 50 条
 *
 * 幂等：账号带时间后缀，收尾清理本次造数与账号
 */
import { execSync } from 'child_process';

const BASE = process.env.LB_BASE || 'http://localhost:3000';
const API = `${BASE}/api`;
const SUF = String(Date.now()).slice(-8);
const PWD = '123456';
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `r92${x}_${SUF}`);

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
 * 清限流键
 * @param {string} action
 */
function flush_rl(action) {
    try {
        execSync(`docker exec dafu-redis redis-cli EVAL "local ks=redis.call('keys','rl:${action}:*'); for i,k in ipairs(ks) do redis.call('del',k) end; return #ks" 0`, { stdio: 'pipe' });
    } catch { /* 跳过 */ }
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
 * @param {string} username
 * @param {string} nickname
 * @returns {Promise<{id:number, token:string}>}
 */
async function make_user(username, nickname) {
    db(`INSERT INTO user (username, password, nickname, role, created_at)
        SELECT '${username}', password, '${nickname}', 0, NOW() FROM user WHERE username = 'linfoodie'
        AND NOT EXISTS (SELECT 1 FROM user WHERE username = '${username}');`);
    const id = Number(db(`SELECT id FROM user WHERE username = '${username}' LIMIT 1;`));
    flush_rl('login');
    const r = await req('POST', '/auth/login', null, {
        username, password: PWD, ...(await captcha()),
    });
    return { id, token: r.json && r.json.data && r.json.data.token };
}

/**
 * 清理
 * @param {number[]} uids
 * @param {number} reviewId
 */
function cleanup(uids, reviewId) {
    try {
        const inList = uids.join(',');
        db(`DELETE FROM review_like WHERE user_id IN (${inList}) OR review_id = ${reviewId};
            DELETE FROM post_like WHERE user_id IN (${inList}) OR post_id IN (SELECT id FROM post WHERE user_id IN (${inList}));
            DELETE FROM notification WHERE user_id IN (${inList});
            DELETE FROM privacy_setting WHERE user_id IN (${inList});
            DELETE FROM review WHERE id = ${reviewId};
            DELETE FROM post WHERE user_id IN (${inList});
            DELETE FROM user WHERE id IN (${inList});`);
    } catch { /* 清理失败不覆盖断言 */ }
}

async function main() {
    console.log(`\n=== r92 · T-13 点赞通知合并  BASE=${API} ===\n`);

    const users = [];
    for (let i = 0; i < NAMES.length; i++) {
        users.push(await make_user(NAMES[i], NAMES[i].replace(/_.*$/, '')));
    }
    const [a, b, c, d, e, f] = users;
    if (![a, b, c, d, e, f].every((u) => u.token)) {
        console.error('前置失败：临时账号登录不完整');
        cleanup(users.map((u) => u.id), 0);
        process.exit(1);
    }
    console.log('  前置：6 个临时账号登录成功');

    const stationId = Number(db('SELECT id FROM station WHERE status < 2 ORDER BY id LIMIT 1;'));
    db(`INSERT INTO review (user_id, subject_type, subject_id, overall_score, dimension_scores, content, status)
        VALUES (${a.id}, 1, ${stationId}, 4.5, '{}', 'r92合并测试评价', 0);`);
    const reviewId = Number(db(`SELECT id FROM review WHERE user_id = ${a.id} AND subject_id = ${stationId} LIMIT 1;`));

    const like = (u) => { flush_rl('vote'); return req('POST', `/reviews/${reviewId}/like`, u.token); };

    const likeB = await like(b);
    const n1 = await req('GET', '/notifications', a.token);
    const list1 = (n1.json.data && n1.json.data.list) || [];
    const likes1 = list1.filter((x) => x.type === 'like');
    assert(likeB.status === 200 && likes1.length === 1 && likes1[0].mergedCount === 1,
        'N1 首次点赞产生 like 通知', JSON.stringify(likes1[0]));

    await like(c);
    await like(d);
    const n2 = await req('GET', '/notifications', a.token);
    const list2 = (n2.json.data && n2.json.data.list) || [];
    const likes2 = list2.filter((x) => x.type === 'like');
    assert(likes2.length === 1 && likes2[0].mergedCount === 3,
        'N2 24h 内 3 次点赞合并 = 1 条', `len=${likes2.length} merged=${likes2[0] && likes2[0].mergedCount}`);

    assert(String((likes2[0] || {}).content || '').includes(NAMES[3].replace(/_.*$/, '')),
        'N3 合并组保留最新内容', (likes2[0] || {}).content);

    db(`UPDATE notification SET created_at = DATE_SUB(NOW(), INTERVAL 25 HOUR)
        WHERE user_id = ${a.id} AND content LIKE '%${NAMES[1].replace(/_.*$/, '')}%';`);
    const n3 = await req('GET', '/notifications', a.token);
    const list3 = (n3.json.data && n3.json.data.list) || [];
    const counts = list3.filter((x) => x.type === 'like')
        .map((x) => x.mergedCount).sort((x, y) => y - x);
    assert(counts.length === 2 && counts[0] === 2 && counts[1] === 1,
        'N4 超过 24h 不并入', JSON.stringify(counts));

    const rawBefore = Number(db(`SELECT COUNT(*) FROM notification WHERE user_id = ${a.id};`));
    assert(n3.json.data.unread === rawBefore, 'N5 unread 按原始记录数', `unread=${n3.json.data.unread} raw=${rawBefore}`);

    await req('POST', '/notifications/read', a.token);
    const n4 = await req('GET', '/notifications', a.token);
    assert(n4.json.data.unread === 0, 'N6 全部已读 → unread=0');

    await req('PUT', '/me/privacy', a.token, { notification_enabled: 0 });
    await like(e);
    const raw1 = Number(db(`SELECT COUNT(*) FROM notification WHERE user_id = ${a.id};`));
    assert(raw1 === rawBefore, 'N7 关闭总开关 → 不再产生', `raw=${raw1}`);

    await req('PUT', '/me/privacy', a.token, { notification_enabled: 1 });
    await like(f);
    const raw2 = Number(db(`SELECT COUNT(*) FROM notification WHERE user_id = ${a.id};`));
    assert(raw2 === rawBefore + 1, 'N8 恢复总开关 → 通知恢复', `raw=${raw2}`);

    const n5 = await req('GET', '/notifications', a.token);
    const list5 = (n5.json.data && n5.json.data.list) || [];
    const desc = list5.every((x, i) => i === 0
        || new Date(list5[i - 1].created_at).getTime() >= new Date(x.created_at).getTime());
    assert(list5.length <= 50 && desc, 'N9 时间倒序且 ≤50 条', `len=${list5.length}`);

    // N10（补充）：动态点赞同样写 like 通知，ref_type=post
    db(`INSERT INTO post (user_id, content, images, topics, links) VALUES (${a.id}, 'r92动态点赞测试', '[]', '[]', '[]');`);
    const postId = Number(db(`SELECT id FROM post WHERE user_id = ${a.id} ORDER BY id DESC LIMIT 1;`));
    await req('POST', `/posts/${postId}/like`, e.token);
    const raw3 = Number(db(`SELECT COUNT(*) FROM notification WHERE user_id = ${a.id};`));
    const postRef = db(`SELECT ref_type FROM notification WHERE user_id = ${a.id} AND ref_type = 'post' AND ref_id = ${postId} LIMIT 1;`);
    assert(raw3 === raw2 + 1 && postRef === 'post', 'N10 动态点赞写 like 通知（ref_type=post）', `raw=${raw3} ref=${postRef}`);

    console.log(`\n=== r92 结果：${pass} 通过 / ${fail} 失败 ===`);
    cleanup(users.map((u) => u.id), reviewId);
    process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
