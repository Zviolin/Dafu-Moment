/**
 * 并发 / 幂等测试（CONC-*）
 *
 * 目的：对「一人一次 / 只能领一次 / 计数不超发」这类业务规则做真实并发压测，断言：
 *   1. 业务唯一约束在并发下成立（签到/领取/打卡/点评：恰好 1 次成功，其余 409，且 0 个 5xx）
 *   2. 计数型操作最终一致（点赞 / 收藏 / 关注 / 评论：结果与数据库真实行数一致）
 *   3. 金币/道具/经验等「余额」类字段不超发、不超扣、无负值
 *
 * 运行：node concurrency.test.mjs        （需 8095 服务 + 后端 DEBUG=true）
 * 幂等：自建随机账号，结束时清理；只读种子评价做点赞目标（结束后把该用户点赞复位）
 */
import { execFileSync } from 'node:child_process';
import { create_suite, create_api, assert, assert_eq, reset_rate_limit } from './_test-kit.mjs';
import { cleanup_fixtures } from './_fixture-cleanup.mjs';

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const api = create_api(BASE);
const S = create_suite({ key: 'concurrency', title: '并发 / 幂等 / 余额一致性', layer: 'API', base: BASE });

const STAMP = Date.now().toString(36);
const UNAME = `it_conc_${STAMP}`;
const PWD = 'it123456';
const N = 12; // 并发度

let U = '';
let UID = 0;

/** 容器内直连 MySQL 查询（仅测试环境） */
function sql_num(q) {
    try {
        const out = execFileSync('docker', [
            'exec', 'dafu-mysql', 'mysql', '-uroot', '-pdafu_root_2026', '--default-character-set=utf8mb4', '-N', '-B', '-e', q,
        ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
        return Number((out.split(/\r?\n/)[0] || '0').split('\t')[0]);
    } catch {
        return NaN;
    }
}

/** 并发打同一个请求 N 次 */
async function burst(method, path, body, token, n = N) {
    return Promise.all(Array.from({ length: n }, () => api.req(method, path, body, token)));
}

/** 统计结果分布 */
function tally(results) {
    const m = {};
    for (const r of results) {
        const k = `${r.status}/${r.code}`;
        m[k] = (m[k] || 0) + 1;
    }
    return m;
}

process.on('exit', () => {
    try { cleanup_fixtures({ prefixes: [], usernames: [UNAME] }); } catch { /* 忽略 */ }
});

console.log(`\n=== 并发 / 幂等 / 余额一致性（并发度 ${N}，${BASE}） ===\n`);
reset_rate_limit();
{
    const u = await api.register(UNAME, PWD, '并发测试员');
    U = u.token; UID = Number(u.user.id);
    console.log(`  测试账号 ${UNAME} (id=${UID})`);
}

/* ══════════════ 1. 唯一约束类（恰好一次成功） ══════════════ */
console.log('\n[分组] 唯一约束 · 并发下恰好一次成功');

await S.case_it('CONC-001', `并发签到 ${N} 次：恰好 1 次成功，其余 409，0 个 5xx；金币只加一次`, async () => {
    reset_rate_limit();
    const rs = await burst('POST', '/api/signin', {}, U);
    const ok = rs.filter((r) => r.status === 200 && r.code === 0);
    const conflict = rs.filter((r) => r.status === 409 && r.code === 40402);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(ok.length, 1, `成功次数（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(conflict.length, N - 1, '冲突次数');
    const rows = sql_num(`SELECT COUNT(*) FROM dafu.user_signin WHERE user_id = ${UID}`);
    assert_eq(rows, 1, 'user_signin 行数');
    const coinRows = sql_num(`SELECT COUNT(*) FROM dafu.coin_transaction WHERE user_id = ${UID} AND biz_type = 9`);
    assert_eq(coinRows, 1, '签到金币流水行数');
    const pet = (await api.req('GET', '/api/me/pet', undefined, U)).data;
    assert_eq(pet.props, 1, '道具只发 1 个');
    assert_eq(pet.coins, ok[0].data.reward_coins, '金币余额 = 单次奖励');
}, { group: '唯一约束', priority: 'P0' });

await S.case_it('CONC-002', `并发领取同一每日任务 ${N} 次：恰好 1 次成功，金币不超发`, async () => {
    reset_rate_limit();
    const before = (await api.req('GET', '/api/me/pet', undefined, U)).data.coins;
    const tasks = (await api.req('GET', '/api/me/tasks', undefined, U)).data;
    const daily = tasks.daily.find((t) => t.action_type === 1); // 每日签到任务（已满足）
    assert(daily && daily.claimable, '每日签到任务应可领取');
    const rs = await burst('POST', `/api/tasks/${daily.id}/claim`, {}, U);
    const ok = rs.filter((r) => r.status === 200 && r.code === 0);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(ok.length, 1, `成功次数（分布 ${JSON.stringify(tally(rs))}）`);
    const after = (await api.req('GET', '/api/me/pet', undefined, U)).data.coins;
    assert_eq(after, before + daily.reward_coins, '金币只增加一次奖励');
    const claims = sql_num(`SELECT COUNT(*) FROM dafu.task_claim WHERE user_id = ${UID} AND task_id = ${daily.id} AND status = 2`);
    assert_eq(claims, 1, 'task_claim 已领取记录数');
    const flows = sql_num(`SELECT COUNT(*) FROM dafu.coin_transaction WHERE user_id = ${UID} AND biz_type = 1 AND biz_id = ${daily.id}`);
    assert_eq(flows, 1, '任务奖励金币流水行数');
}, { group: '唯一约束', priority: 'P0' });

await S.case_it('CONC-003', `并发同一地点打卡 ${N} 次：恰好 1 次成功，其余 409`, async () => {
    const canteens = (await api.req('GET', '/api/canteens')).data;
    const cid = canteens[0].id;
    const rs = await burst('POST', '/api/checkin', { canteenId: cid }, U);
    const ok = rs.filter((r) => r.status === 200 && r.code === 0);
    const conflict = rs.filter((r) => r.status === 409 && r.code === 40402);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(ok.length, 1, `成功次数（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(conflict.length, N - 1, '冲突次数');
    assert_eq(sql_num(`SELECT COUNT(*) FROM dafu.check_in WHERE user_id = ${UID} AND canteen_id = ${cid}`), 1, 'check_in 行数');
}, { group: '唯一约束', priority: 'P0' });

await S.case_it('CONC-004', `并发对同一菜品发点评 ${N} 次：恰好 1 条落库，其余 409`, async () => {
    reset_rate_limit(['review']);
    const dishes = (await api.req('GET', '/api/dishes?pageSize=1')).data;
    const dish = dishes.list[0];
    const detail = (await api.req('GET', `/api/dishes/${dish.id}`)).data;
    const dims = (await api.req('GET', `/api/dimensions?type=${detail.dish.canteen_type}`)).data;
    const scores = {};
    for (const d of dims) scores[d.key] = 4;
    const rs = await burst('POST', '/api/reviews', {
        subjectType: 0, subjectId: dish.id, dimensionScores: scores, content: `并发重复点评 ${STAMP}`,
    }, U);
    const ok = rs.filter((r) => r.status === 200 && r.code === 0);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(ok.length, 1, `成功次数（分布 ${JSON.stringify(tally(rs))}）`);
    const cnt = sql_num(`SELECT COUNT(*) FROM dafu.review WHERE user_id = ${UID} AND subject_type = 0 AND subject_id = ${dish.id}`);
    assert_eq(cnt, 1, 'review 行数');
    // 清理：删除这条评价（恢复聚合）
    const rid = ok[0].data.reviewId;
    const del = await api.req('DELETE', `/api/reviews/${rid}`, undefined, U);
    assert(del.status === 200 && del.code === 0, '清理评价失败');
}, { group: '唯一约束', priority: 'P0' });

/* ══════════════ 2. 计数型（最终一致） ══════════════ */
console.log('\n[分组] 计数型 · 并发后最终一致');

await S.case_it('CONC-005', `并发喂食 ${N} 次（仅 1 个道具、0 金币）：不 5xx、不超扣，成功数 = 可用资源数`, async () => {
    // 上一步签到的道具已在 CONC-002 后余额：签到 10 + 任务奖励；这里重新读宠物状态
    const pet0 = (await api.req('GET', '/api/me/pet', undefined, U)).data;
    const props0 = pet0.props; // 应为 1
    const coins0 = pet0.coins; // 10 + 任务奖励
    const maxFeeds = props0 + Math.floor(coins0 / pet0.feed_price);
    assert(maxFeeds >= 1 && maxFeeds <= 4, `可用资源应有限（props=${props0} coins=${coins0} max=${maxFeeds}）`);
    const rs = await burst('POST', '/api/me/pet/feed', {}, U);
    const ok = rs.filter((r) => r.status === 200 && r.code === 0);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(ok.length, maxFeeds, `成功喂食次数应 = 可用资源数 ${maxFeeds}（分布 ${JSON.stringify(tally(rs))}）`);
    const pet1 = (await api.req('GET', '/api/me/pet', undefined, U)).data;
    assert(pet1.coins >= 0, `金币不应为负: ${pet1.coins}`);
    assert(pet1.props >= 0, `道具不应为负: ${pet1.props}`);
    assert_eq(pet1.feed_total, pet0.feed_total + maxFeeds, 'feed_total 与实际成功次数一致');
    const records = sql_num(`SELECT COUNT(*) FROM dafu.feed_record WHERE user_id = ${UID}`);
    assert_eq(records, maxFeeds, 'feed_record 行数');
}, { group: '计数一致', priority: 'P0' });

await S.case_it('CONC-006', `并发点赞同一条评价 ${N} 次：不 5xx，like_count 与 review_like 真实行数一致`, async () => {
    reset_rate_limit(['vote']);
    // 不限对象的评价流（带 subjectType 时必须同时带 subjectId，否则 422）
    const list = (await api.req('GET', '/api/reviews?page=1&size=5')).data.list || [];
    const target = list.find((r) => Number(r.status) === 0) || list[0];
    assert(target, '需要一条评价样本');
    const beforeLiked = sql_num(`SELECT COUNT(*) FROM dafu.review_like WHERE user_id = ${UID} AND review_id = ${target.id}`);
    const rs = await burst('POST', `/api/reviews/${target.id}/like`, {}, U);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '每次 toggle 都应成功');
    // 偶数次 toggle 回到原状态；奇数则翻转
    const afterLiked = sql_num(`SELECT COUNT(*) FROM dafu.review_like WHERE user_id = ${UID} AND review_id = ${target.id}`);
    const expectedLiked = N % 2 === 0 ? beforeLiked : 1 - beforeLiked;
    assert_eq(afterLiked, expectedLiked, 'toggle 奇偶性结果');
    const real = sql_num(`SELECT COUNT(*) FROM dafu.review_like WHERE review_id = ${target.id}`);
    const cached = sql_num(`SELECT like_count FROM dafu.review WHERE id = ${target.id}`);
    assert_eq(cached, real, 'like_count 缓存值应等于 review_like 真实行数');
    const detail = (await api.req('GET', `/api/reviews/${target.id}`, undefined, U)).data;
    assert_eq(detail.likeCount, real, '详情接口 likeCount 与真实行数一致');
    // 清理：若处于已赞状态，再点一次复位
    if (afterLiked === 1 && beforeLiked === 0) {
        await api.req('POST', `/api/reviews/${target.id}/like`, {}, U);
    }
}, { group: '计数一致', priority: 'P0' });

await S.case_it('CONC-007', `并发点赞同一条动态 ${N} 次：不 409/5xx，like_count 与 post_like 真实行数一致`, async () => {
    const pub = await api.req('POST', '/api/posts', { content: `并发点赞测试 ${STAMP}` }, U);
    assert(pub.status === 200 && pub.data.id, '发布动态失败');
    const pid = pub.data.id;
    const rs = await burst('POST', `/api/posts/${pid}/like`, {}, U);
    const err5xx = rs.filter((r) => r.status >= 500);
    const err409 = rs.filter((r) => r.status === 409);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(err409.length, 0, `不应出现 409（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '每次 toggle 都应成功');
    const real = sql_num(`SELECT COUNT(*) FROM dafu.post_like WHERE post_id = ${pid}`);
    const cached = sql_num(`SELECT like_count FROM dafu.post WHERE id = ${pid}`);
    assert_eq(cached, real, 'post.like_count 应等于 post_like 真实行数');
    assert_eq(real, N % 2, '偶数次 toggle 后应为未赞');
    await api.req('DELETE', `/api/posts/${pid}`, undefined, U);
}, { group: '计数一致', priority: 'P0' });

await S.case_it('CONC-008', `并发收藏同一对象 ${N} 次：不 5xx，favorite 表唯一一行（一人一对象一条）`, async () => {
    const canteens = (await api.req('GET', '/api/canteens')).data;
    const cid = canteens[0].id;
    const rs = await burst('POST', '/api/favorites', { subjectType: 2, subjectId: cid, listType: 0 }, U);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '每次写入都应成功（幂等 upsert）');
    assert_eq(sql_num(`SELECT COUNT(*) FROM dafu.favorite WHERE user_id = ${UID} AND subject_type = 2 AND subject_id = ${cid}`), 1, 'favorite 唯一行');
    const st = await api.req('GET', `/api/favorites/status?targetType=2&targetId=${cid}`, undefined, U);
    assert(st.data.favored === true, '收藏状态应为已收藏');
    await api.req('DELETE', `/api/favorites/2/${cid}`, undefined, U);
}, { group: '计数一致', priority: 'P1' });

await S.case_it('CONC-009', `并发关注同一用户 ${N} 次：不 5xx，follow_relation 唯一一行`, async () => {
    reset_rate_limit(['follow']);
    const rs = await burst('POST', '/api/users/1/follow', {}, U);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '每次关注都应成功（幂等）');
    assert_eq(sql_num(`SELECT COUNT(*) FROM dafu.follow_relation WHERE follower_id = ${UID} AND followee_id = 1 AND deleted_at IS NULL`), 1, 'follow_relation 唯一行');
    const st = await api.req('GET', '/api/users/1/follow-status', undefined, U);
    assert(st.data.followed === true, '关注状态应为已关注');
    await api.req('DELETE', '/api/users/1/follow', undefined, U);
}, { group: '计数一致', priority: 'P1' });

await S.case_it('CONC-010', `并发评论同一条动态 ${N} 次：全部落库，comment_count = 评论真实行数`, async () => {
    reset_rate_limit(['comment']);
    const pub = await api.req('POST', '/api/posts', { content: `并发评论测试 ${STAMP}` }, U);
    const pid = pub.data.id;
    const rs = await burst('POST', `/api/posts/${pid}/comments`, { content: '并发评论' }, U);
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '评论成功数');
    const real = sql_num(`SELECT COUNT(*) FROM dafu.post_comment WHERE parent_type = 1 AND parent_id = ${pid} AND deleted_at IS NULL`);
    assert_eq(real, N, 'post_comment 行数');
    const cached = sql_num(`SELECT comment_count FROM dafu.post WHERE id = ${pid}`);
    assert_eq(cached, real, 'post.comment_count 与真实行数一致');
    await api.req('DELETE', `/api/posts/${pid}`, undefined, U);
}, { group: '计数一致', priority: 'P1' });

await S.case_it('CONC-011', `并发创建收藏分组 ${N} 次：全部成功且分组独立（无主键冲突）`, async () => {
    const rs = await Promise.all(Array.from({ length: N }, (_, i) => api.req('POST', '/api/me/favorite-groups', { name: `并发分组${STAMP}_${i}` }, U)));
    const err5xx = rs.filter((r) => r.status >= 500);
    assert_eq(err5xx.length, 0, `5xx 数量（分布 ${JSON.stringify(tally(rs))}）`);
    assert_eq(rs.filter((r) => r.status === 200 && r.code === 0).length, N, '创建成功数');
    const cnt = sql_num(`SELECT COUNT(*) FROM dafu.favorite_group WHERE user_id = ${UID}`);
    assert_eq(cnt, N, 'favorite_group 行数');
    for (const r of rs) {
        if (r.data && r.data.id) await api.req('DELETE', `/api/me/favorite-groups/${r.data.id}`, undefined, U);
    }
}, { group: '计数一致', priority: 'P2' });

/* ══════════════ 收尾 ══════════════ */
await S.case_it('CLEAN-001', '收尾：清理并发测试账号及其派生数据', async () => {
    const r = cleanup_fixtures({ prefixes: [], usernames: [UNAME] });
    assert(r.users >= 1, `应清理测试账号，实际 ${r.users}`);
}, { group: '清理', priority: 'P1' });

const out = S.write();
process.exit(out.fail > 0 ? 1 : 0);
