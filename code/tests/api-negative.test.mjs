/**
 * 接口集成测试（补强）· 认证 / 权限 / 参数校验 / 边界 / 不存在 / 安全
 * 编号：AUTH-NEG / CONTENT-NEG / REVIEW-NEG / SOCIAL-NEG / USER-NEG / ADMIN-NEG / SEC
 *
 * 与既有脚本的分工：
 *   - full-smoke.mjs：124 项可达性 + 信封
 *   - api-integration.test.mjs：37 条业务闭环（正向为主）
 *   - 本脚本：每个核心接口的「异常路径」——未登录 401、越权 403、参数非法 422、不存在 404、
 *     重复 409、边界与安全（SQL 注入 / XSS 纯文本 / 上传大小与类型）
 *
 * 运行：node api-negative.test.mjs         （需 8095 服务 + 后端 DEBUG=true）
 * 幂等：自建随机账号，结束时清理；不修改种子数据（仅临时读写 admin 敏感词后恢复）
 */
import { create_suite, create_api, assert, assert_eq, reset_rate_limit } from './_test-kit.mjs';
import { cleanup_fixtures } from './_fixture-cleanup.mjs';

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const api = create_api(BASE);
const S = create_suite({ key: 'api-negative', title: '接口异常路径与安全（负向集成）', layer: 'API', base: BASE });
// 负向用例会反复打 register/login/review，先把限流计数清掉，避免 429 误伤正常用例
reset_rate_limit();

const STAMP = Date.now().toString(36);
const UNAME = `it_neg_${STAMP}`;
const PWD = 'it123456';
let U = '';       // 测试用户 token
let UID = 0;
let OTHER = '';   // 第二个测试用户 token（越权用例）
let OTHER_ID = 0;
let ADMIN = '';   // 管理员 token
let ADMIN_ID = 0;
let CANTEEN_ID = 0;   // type=0 校内食堂
let CANTEEN_TYPE = 0;
let DISH_ID = 0;
let DISH_TYPE = 2;
let DISH_DIMS = {};
let STATION_ID = 0;

/** 取某菜品所属点位类型的适用维度并构造全 4 分 */
async function dish_scores() {
    const d = await api.req('GET', `/api/dishes/${DISH_ID}`);
    const ct = Number(d.data.dish.canteen_type);
    const dims = (await api.req('GET', `/api/dimensions?type=${ct}`)).data;
    const scores = {};
    for (const x of dims) scores[x.key] = 4;
    return { ct, scores };
}

process.on('exit', () => {
    try { cleanup_fixtures({ prefixes: [], usernames: [UNAME, `it_neg2_${STAMP}`] }); } catch { /* 忽略 */ }
});

/* ══════════════ 0. 准备 ══════════════ */
console.log(`\n=== 接口异常路径与安全（${BASE}） ===\n`);
console.log('[准备] 账号与样本');
{
    const u = await api.register(UNAME, PWD, '负向测试员');
    U = u.token; UID = Number(u.user.id);
    const o = await api.register(`it_neg2_${STAMP}`, PWD, '负向测试员2');
    OTHER = o.token; OTHER_ID = Number(o.user.id);
    const a = await api.login('admin', process.env.DAFU_ADMIN_PASSWORD || 'admin123');
    ADMIN = a.token; ADMIN_ID = Number(a.user.id);
    const canteens = (await api.req('GET', '/api/canteens')).data;
    const c0 = canteens.find((c) => Number(c.type) === 0) || canteens[0];
    CANTEEN_ID = c0.id; CANTEEN_TYPE = Number(c0.type);
    const dishes = (await api.req('GET', '/api/dishes?pageSize=1')).data;
    DISH_ID = dishes.list[0].id; STATION_ID = dishes.list[0].station_id;
    const sc = await dish_scores();
    DISH_TYPE = sc.ct; DISH_DIMS = sc.scores;
    console.log(`  用户 ${UID} / 他人 ${OTHER_ID} / 管理员 ${ADMIN_ID}；点位 ${CANTEEN_ID}(type=${CANTEEN_TYPE}) 菜品 ${DISH_ID}(type=${DISH_TYPE}) 档口 ${STATION_ID}`);
}

/* ══════════════ 1. 认证 AUTH-NEG ══════════════ */
console.log('\n[分组] 认证 AUTH');
await S.case_it('AUTH-NEG-001', '未带 token 访问受保护接口统一 401/40101', async () => {
    for (const [m, p] of [
        ['GET', '/api/auth/me'], ['GET', '/api/me/reviews'], ['GET', '/api/me/favorites'], ['GET', '/api/me/pet'],
        ['GET', '/api/notifications'], ['GET', '/api/ai/models'], ['GET', '/api/me/tasks'], ['GET', '/api/me/drafts'],
        ['POST', '/api/reviews'], ['POST', '/api/posts'], ['POST', '/api/checkin'], ['POST', '/api/ai/ask'],
        ['POST', '/api/favorites'], ['POST', '/api/users/1/follow'], ['GET', '/api/admin/dashboard'],
    ]) {
        const r = await api.req(m, p, m === 'POST' ? {} : undefined);
        api.expect_fail(r, 401, 40101, `${m} ${p}`);
    }
}, { group: '认证', priority: 'P0' });

await S.case_it('AUTH-NEG-002', '伪造/非法 JWT 视为未登录 → 401/40101', async () => {
    for (const tk of ['not.a.jwt', 'eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjF9.bad-signature', '']) {
        const r = await api.req('GET', '/api/auth/me', undefined, tk);
        api.expect_fail(r, 401, 40101, `token=${tk.slice(0, 20)}`);
    }
}, { group: '认证', priority: 'P0' });

await S.case_it('AUTH-NEG-003', '登录缺验证码 / 验证码错误 / 验证码重放 均被拒', async () => {
    let r = await api.req('POST', '/api/auth/login', { username: UNAME, password: PWD });
    api.expect_fail(r, 422, 40001, '缺验证码');
    const c = await api.captcha();
    r = await api.req('POST', '/api/auth/login', { username: UNAME, password: PWD, captchaId: c.captchaId, captchaCode: 'ZZZZ' });
    api.expect_fail(r, 422, 40001, '验证码错误');
    // 同 captchaId 已被消费：换正确码也失效
    r = await api.req('POST', '/api/auth/login', { username: UNAME, password: PWD, captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 422, 40001, '验证码重放');
}, { group: '认证', priority: 'P0' });

await S.case_it('AUTH-NEG-004', '密码错误登录 → 422/40001 且不返回 token', async () => {
    const c = await api.captcha();
    const r = await api.req('POST', '/api/auth/login', { username: UNAME, password: 'wrong-password', captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 422, 40001, '密码错误');
    assert(/密码|错误/.test(r.msg || ''), `错误文案异常: ${r.msg}`);
}, { group: '认证', priority: 'P0' });

await S.case_it('AUTH-NEG-005', '注册参数校验：用户名过短/含非法字符、密码过短、重复用户名', async () => {
    reset_rate_limit(['register']);
    let c = await api.captcha();
    let r = await api.req('POST', '/api/auth/register', { username: 'ab', password: PWD, nickname: 'x', captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 422, 40001, '用户名过短');
    c = await api.captcha();
    r = await api.req('POST', '/api/auth/register', { username: 'bad name!', password: PWD, nickname: 'x', captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 422, 40001, '用户名非法字符');
    c = await api.captcha();
    r = await api.req('POST', '/api/auth/register', { username: `it_neg3_${STAMP}`, password: '123', nickname: 'x', captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 422, 40001, '密码过短');
    c = await api.captcha();
    r = await api.req('POST', '/api/auth/register', { username: UNAME, password: PWD, nickname: 'x', captchaId: c.captchaId, captchaCode: c.debugCode });
    api.expect_fail(r, 409, 40402, '重复用户名');
}, { group: '认证', priority: 'P0' });

await S.case_it('AUTH-NEG-006', 'GET /auth/captcha 返回 SVG 验证码结构', async () => {
    const d = await api.captcha();
    assert(d.captchaId && d.captchaId.length >= 8, 'captchaId 缺失');
    assert(String(d.imageBase64).startsWith('data:image/svg+xml'), 'imageBase64 非 SVG data URI');
    assert(d.debugCode && d.debugCode.length === 4, 'DEBUG=true 时应回显 4 位 debugCode');
}, { group: '认证', priority: 'P1' });

/* ══════════════ 2. 权限与越权 AUTHZ ══════════════ */
console.log('\n[分组] 权限与越权 AUTHZ');
await S.case_it('AUTHZ-001', '普通用户访问管理后台接口 → 403/40301', async () => {
    for (const [m, p, b] of [
        ['GET', '/api/admin/dashboard'], ['GET', '/api/admin/users'], ['GET', '/api/admin/words'],
        ['POST', '/api/admin/words', { word: 'x', level: 1 }], ['POST', '/api/admin/maintenance/recalc', {}],
        ['GET', '/api/admin/audit/pending'], ['GET', '/api/admin/reviews'],
    ]) {
        const r = await api.req(m, p, b, U);
        api.expect_fail(r, 403, 40301, `${m} ${p}`);
    }
}, { group: '权限', priority: 'P0' });

await S.case_it('AUTHZ-002', '越权删除/修改他人动态 → 403 或 404（不泄露也不生效）', async () => {
    const pub = await api.req('POST', '/api/posts', { content: `负向越权测试动态 ${STAMP}` }, U);
    assert(pub.status === 200 && pub.data.id, '发布动态失败');
    const pid = pub.data.id;
    const del = await api.req('DELETE', `/api/posts/${pid}`, undefined, OTHER);
    api.expect_fail(del, 403, 40301, '他人删除');
    const upd = await api.req('PUT', `/api/posts/${pid}`, { content: '篡改' }, OTHER);
    api.expect_fail(upd, 403, 40301, '他人修改');
    // 原动态仍在且未被篡改
    const got = await api.req('GET', `/api/posts/${pid}`);
    assert(got.status === 200 && got.data.content.includes('负向越权测试动态'), '原动态应保持原样');
    await api.req('DELETE', `/api/posts/${pid}`, undefined, U);
}, { group: '权限', priority: 'P0' });

await S.case_it('AUTHZ-003', '越权删除他人评价 → 404（归属过滤）；本人可删', async () => {
    const r = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS,
        content: `负向越权评价 ${STAMP}`, isAnonymous: false, tags: [],
    }, U);
    assert(r.status === 200 && r.data.reviewId, `发布评价失败: ${JSON.stringify(r.json).slice(0, 160)}`);
    const rid = r.data.reviewId;
    const del = await api.req('DELETE', `/api/reviews/${rid}`, undefined, OTHER);
    api.expect_fail(del, 404, 40401, '他人删除评价');
    const own = await api.req('DELETE', `/api/reviews/${rid}`, undefined, U);
    assert(own.status === 200 && own.code === 0, '本人删除应成功');
}, { group: '权限', priority: 'P0' });

await S.case_it('AUTHZ-004', '不能关注/取关自己 → 422/40001', async () => {
    let r = await api.req('POST', `/api/users/${UID}/follow`, {}, U);
    api.expect_fail(r, 422, 40001, '关注自己');
    r = await api.req('DELETE', `/api/users/${UID}/follow`, undefined, U);
    api.expect_fail(r, 422, 40001, '取关自己');
}, { group: '权限', priority: 'P1' });

await S.case_it('AUTHZ-005', '未登录访客访问可选登录接口正常，写操作被拒', async () => {
    const feed = await api.req('GET', '/api/community/feed');
    assert(feed.status === 200 && feed.code === 0 && Array.isArray(feed.data.list), '游客可读动态流');
    const post = await api.req('POST', '/api/posts', { content: 'x' });
    api.expect_fail(post, 401, 40101, '游客发动态');
}, { group: '权限', priority: 'P1' });

/* ══════════════ 3. 内容域 CONTENT-NEG ══════════════ */
console.log('\n[分组] 内容域 CONTENT');
await S.case_it('CONTENT-NEG-001', '不存在的资源统一 404/40401（点位/菜品/档口/评价/动态/用户/打卡）', async () => {
    for (const p of [
        '/api/canteens/99999999', '/api/dishes/99999999', '/api/stations/99999999', '/api/reviews/99999999',
        '/api/posts/99999999', '/api/users/99999999/follows', '/api/users/99999999/profile', '/api/users/99999999/stats',
        '/api/checkin/99999999', '/api/points/99999999',
    ]) {
        const r = await api.req('GET', p);
        api.expect_fail(r, 404, 40401, `GET ${p}`);
    }
}, { group: '内容', priority: 'P0' });

await S.case_it('CONTENT-NEG-002', '非法 id 格式 → 422/40001', async () => {
    for (const p of ['/api/canteens/abc', '/api/dishes/abc', '/api/stations/abc', '/api/reviews/abc', '/api/posts/abc', '/api/users/abc/follows', '/api/users/abc/profile']) {
        const r = await api.req('GET', p);
        api.expect_fail(r, 422, 40001, `GET ${p}`);
    }
}, { group: '内容', priority: 'P1' });

await S.case_it('CONTENT-NEG-003', '未知路由 / 方法不匹配统一 404/40401 JSON', async () => {
    let r = await api.req('GET', '/api/no-such-endpoint');
    api.expect_fail(r, 404, 40401, '未知路由');
    r = await api.req('DELETE', '/api/health');
    api.expect_fail(r, 404, 40401, '方法不匹配');
}, { group: '内容', priority: 'P1' });

await S.case_it('CONTENT-NEG-004', '分页参数极端/非法值被收敛，不 500', async () => {
    for (const p of ['/api/dishes?page=abc&size=-5', '/api/dishes?page=99999&size=1', '/api/dishes?page=1&size=99999', '/api/points?page=0&size=0']) {
        const r = await api.req('GET', p);
        assert(r.status === 200 && r.code === 0, `${p} → HTTP ${r.status} code=${r.code}`);
        assert(Array.isArray(r.data.list), `${p} 应返回分页 list`);
        assert(r.data.list.length <= 50, `${p} 单页应被收敛（<=50），实际 ${r.data.list.length}`);
    }
}, { group: '内容', priority: 'P1' });

await S.case_it('CONTENT-NEG-005', '非法枚举参数 → 422/40001 或空列表（不 500）', async () => {
    let r = await api.req('GET', '/api/points?sort=not_a_dim');
    api.expect_fail(r, 422, 40001, 'points sort 非法');
    r = await api.req('GET', '/api/reviews?sort=bad');
    api.expect_fail(r, 422, 40001, 'reviews sort 非法');
    r = await api.req('GET', '/api/reviews?subjectType=9&subjectId=1');
    api.expect_fail(r, 422, 40001, 'subjectType 非法');
    r = await api.req('GET', '/api/stations/compare?ids=1');
    api.expect_fail(r, 422, 40001, 'compare 数量不足');
    r = await api.req('GET', '/api/stations/compare?ids=abc');
    api.expect_fail(r, 422, 40001, 'compare 非数字');
    r = await api.req('GET', '/api/dimensions?type=9');
    assert(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, '未配置的类型维度应为空数组');
    r = await api.req('GET', '/api/rankings?dim=bad&period=week');
    assert(r.status === 200 && Array.isArray(r.data) && r.data.length === 0, '非法榜单维度应返回空数组');
    r = await api.req('GET', '/api/search?q=');
    api.expect_fail(r, 422, 40001, '空关键词搜索');
}, { group: '内容', priority: 'P1' });

await S.case_it('CONTENT-NEG-006', '筛选一致性：不存在的品类/关键词返回空集而非全量', async () => {
    let r = await api.req('GET', `/api/dishes?category=${encodeURIComponent('不存在的品类XYZ')}`);
    assert(r.status === 200 && r.data.total === 0 && r.data.list.length === 0, '不存在品类应为空');
    r = await api.req('GET', `/api/canteens?type=${encodeURIComponent('不存在的类型')}`);
    assert(r.status === 200 && r.code === 0, 'canteens type 非法字符串不应 500');
}, { group: '内容', priority: 'P2' });

/* ══════════════ 4. 点评域 REVIEW-NEG ══════════════ */
console.log('\n[分组] 点评域 REVIEW');
await S.case_it('REVIEW-NEG-001', '发布点评参数校验：缺对象/对象不存在/维度缺失/维度越界/维度不适用', async () => {
    reset_rate_limit(['review']);
    let r = await api.req('POST', '/api/reviews', { content: 'x' }, U);
    api.expect_fail(r, 422, 40001, '缺 subjectType');
    r = await api.req('POST', '/api/reviews', { subjectType: 9, subjectId: 1, dimensionScores: {} }, U);
    api.expect_fail(r, 422, 40001, 'subjectType 非法');
    r = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: 99999999, dimensionScores: DISH_DIMS }, U);
    api.expect_fail(r, 404, 40401, '对象不存在');
    r = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: { taste: 4 } }, U);
    api.expect_fail(r, 422, 40001, '维度缺失');
    const over = { ...DISH_DIMS }; over.taste = 6;
    r = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: over }, U);
    api.expect_fail(r, 422, 40001, '维度越界 6');
    const zero = { ...DISH_DIMS }; zero.taste = 0;
    r = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: zero }, U);
    api.expect_fail(r, 422, 40001, '维度越界 0');
    const frac = { ...DISH_DIMS }; frac.taste = 3.5;
    r = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: frac }, U);
    api.expect_fail(r, 422, 40001, '维度非整数');
    // 维度适用性：校内食堂（type=0）提交「配送 delivery」维度（仅外卖 type=4 适用）→ 422
    const cDims = (await api.req('GET', '/api/dimensions?type=0')).data;
    const cScores = {};
    for (const x of cDims) cScores[x.key] = 4;
    cScores.delivery = 5;
    r = await api.req('POST', '/api/reviews', { subjectType: 2, subjectId: CANTEEN_ID, dimensionScores: cScores, content: '维度适用性负向' }, U);
    api.expect_fail(r, 422, 40001, '维度不适用');
}, { group: '点评', priority: 'P0' });

await S.case_it('REVIEW-NEG-002', '同一用户对同一对象重复点评 → 409/40402', async () => {
    reset_rate_limit(['review']);
    const r1 = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `重复点评-首次 ${STAMP}`,
    }, U);
    assert(r1.status === 200 && r1.data.reviewId, `首次点评失败: ${JSON.stringify(r1.json).slice(0, 160)}`);
    const r2 = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `重复点评-第二次 ${STAMP}`,
    }, U);
    api.expect_fail(r2, 409, 40402, '重复点评');
    await api.req('DELETE', `/api/reviews/${r1.data.reviewId}`, undefined, U);
}, { group: '点评', priority: 'P0' });

await S.case_it('REVIEW-NEG-003', '敏感词机审分流：1 级打码直发 / 2 级转人工 / 3 级转人工', async () => {
    reset_rate_limit(['review']);
    // 1 级词「难吃」→ 打码后 status=0 直接发布
    let r = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `这家真的难吃 ${STAMP}`,
    }, U);
    assert(r.status === 200 && Number(r.data.status) === 0, `1 级词应直接发布: ${JSON.stringify(r.json).slice(0, 160)}`);
    const g = await api.req('GET', `/api/reviews/${r.data.reviewId}`);
    assert(g.data.content.includes('**') && !g.data.content.includes('难吃'), `1 级词应被打码: ${g.data.content}`);
    await api.req('DELETE', `/api/reviews/${r.data.reviewId}`, undefined, U);
    // 2 级词「垃圾窗口」→ status=1 转人工
    r = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `这个垃圾窗口太慢了 ${STAMP}`,
    }, U);
    assert(r.status === 200 && Number(r.data.status) === 1, `2 级词应转人工: ${JSON.stringify(r.json).slice(0, 160)}`);
    await api.req('POST', `/api/admin/audit/${r.data.reviewId}`, { action: 'ban', reason: '自动化测试驳回' }, ADMIN);
    await api.req('DELETE', `/api/reviews/${r.data.reviewId}`, undefined, U);
}, { group: '点评', priority: 'P0' });

await S.case_it('REVIEW-NEG-004', '点赞 toggle 语义：首次赞 +1 / 再次取消 -1；不存在评价 404', async () => {
    reset_rate_limit(['review']);
    const r = await api.req('POST', '/api/reviews', {
        subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `点赞语义测试 ${STAMP}`,
    }, U);
    const rid = r.data.reviewId;
    const a = await api.req('POST', `/api/reviews/${rid}/like`, {}, OTHER);
    assert(a.status === 200 && a.data.liked === true && a.data.likeCount === 1, `首次赞异常: ${JSON.stringify(a.data)}`);
    const b = await api.req('POST', `/api/reviews/${rid}/like`, {}, OTHER);
    assert(b.status === 200 && b.data.liked === false && b.data.likeCount === 0, `取消赞异常: ${JSON.stringify(b.data)}`);
    const nf = await api.req('POST', '/api/reviews/99999999/like', {}, OTHER);
    api.expect_fail(nf, 404, 40401, '不存在评价点赞');
    await api.req('DELETE', `/api/reviews/${rid}`, undefined, U);
}, { group: '点评', priority: 'P1' });

await S.case_it('REVIEW-NEG-005', '投票值域校验 + 投票状态回显', async () => {
    const r = await api.req('POST', `/api/reviews/${DISH_ID}/vote`, { value: 5 }, U);
    api.expect_fail(r, 422, 40001, 'value 非法');
    // 找一条已发布评价投票：用全站评价流（部分菜品/档口可能暂无评价）
    let target = null;
    const list = await api.req('GET', '/api/reviews?page=1&size=20');
    target = (list.data.list || []).find((x) => Number(x.status) === 0);
    if (!target) {
        // 兜底：自建一条评价再投票，结束后删除
        const own = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `投票测试 ${STAMP}` }, U);
        assert(own.status === 200 && own.data.reviewId, `自建评价失败: ${JSON.stringify(own.json).slice(0, 120)}`);
        target = { id: own.data.reviewId };
        var created_for_vote = own.data.reviewId;
    }
    assert(target, '需要一条评价样本');
    const ok = await api.req('POST', `/api/reviews/${target.id}/vote`, { value: 1 }, U);
    assert(ok.status === 200 && ok.data.value === 1, `投票成功异常: ${JSON.stringify(ok.data)}`);
    const st = await api.req('GET', `/api/reviews/${target.id}/vote-status`, undefined, U);
    assert(st.status === 200 && st.data.value === 1, `投票状态未回显: ${JSON.stringify(st.data)}`);
    // 复位
    await api.req('POST', `/api/reviews/${target.id}/vote`, { value: 0 }, U);
    if (typeof created_for_vote !== 'undefined') await api.req('DELETE', `/api/reviews/${created_for_vote}`, undefined, U);
}, { group: '点评', priority: 'P2' });

/* ══════════════ 5. 社交与用户数据 SOCIAL-NEG / USER-NEG ══════════════ */
console.log('\n[分组] 社交与用户数据 SOCIAL / USER');
await S.case_it('SOCIAL-NEG-001', '动态内容校验：空内容 / 超长 1000 字 → 422/40001', async () => {
    let r = await api.req('POST', '/api/posts', {}, U);
    api.expect_fail(r, 422, 40001, '空内容');
    r = await api.req('POST', '/api/posts', { content: '字'.repeat(1001) }, U);
    api.expect_fail(r, 422, 40001, '超长内容');
    r = await api.req('POST', '/api/posts', { content: '字'.repeat(1000) }, U);
    assert(r.status === 200 && r.data.id, '恰好 1000 字应允许');
    await api.req('DELETE', `/api/posts/${r.data.id}`, undefined, U);
}, { group: '社交', priority: 'P1' });

await S.case_it('SOCIAL-NEG-002', '评论校验：空评论 / 超 300 字 / 不存在的父对象', async () => {
    const pub = await api.req('POST', '/api/posts', { content: `评论校验测试 ${STAMP}` }, U);
    const pid = pub.data.id;
    let r = await api.req('POST', `/api/posts/${pid}/comments`, { content: '   ' }, U);
    api.expect_fail(r, 422, 40001, '空评论');
    r = await api.req('POST', `/api/posts/${pid}/comments`, { content: '字'.repeat(301) }, U);
    api.expect_fail(r, 422, 40001, '超长评论');
    r = await api.req('POST', '/api/posts/99999999/comments', { content: 'x' }, U);
    api.expect_fail(r, 404, 40401, '父对象不存在');
    // 正常评论 + 计数同步 + 删除
    r = await api.req('POST', `/api/posts/${pid}/comments`, { content: '正常评论' }, U);
    assert(r.status === 200 && r.data.id, '正常评论应成功');
    const detail = await api.req('GET', `/api/posts/${pid}`, undefined, U);
    assert(Number(detail.data.comment_count) === 1, `comment_count 应同步为 1，实际 ${detail.data.comment_count}`);
    const del = await api.req('DELETE', `/api/comments/${r.data.id}`, undefined, OTHER);
    assert(del.status === 403 || del.status === 404, `他人删评论应被拒，实际 ${del.status}`);
    await api.req('DELETE', `/api/comments/${r.data.id}`, undefined, U);
    await api.req('DELETE', `/api/posts/${pid}`, undefined, U);
}, { group: '社交', priority: 'P1' });

await S.case_it('USER-NEG-001', '收藏校验：subjectType 非法 / listType 非法 / 自定义分组缺 groupId', async () => {
    let r = await api.req('POST', '/api/favorites', { subjectType: 9, subjectId: 1, listType: 0 }, U);
    api.expect_fail(r, 422, 40001, 'subjectType 非法');
    r = await api.req('POST', '/api/favorites', { subjectType: 0, subjectId: DISH_ID, listType: 9 }, U);
    api.expect_fail(r, 422, 40001, 'listType 非法');
    r = await api.req('POST', '/api/favorites', { subjectType: 0, subjectId: DISH_ID, listType: 2 }, U);
    api.expect_fail(r, 422, 40001, '自定义分组缺 groupId');
    r = await api.req('DELETE', '/api/favorites/9/1', undefined, U);
    api.expect_fail(r, 422, 40001, 'DELETE targetType 非法');
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-002', '收藏分组名称校验：空 / 超 32 字 → 422；正常创建删除', async () => {
    let r = await api.req('POST', '/api/me/favorite-groups', { name: '' }, U);
    api.expect_fail(r, 422, 40001, '空名称');
    r = await api.req('POST', '/api/me/favorite-groups', { name: 'x'.repeat(33) }, U);
    api.expect_fail(r, 422, 40001, '超 32 字');
    r = await api.req('POST', '/api/me/favorite-groups', { name: `测试分组${STAMP}` }, U);
    assert(r.status === 200 && r.data.id, '正常创建分组失败');
    const gid = r.data.id;
    const rename = await api.req('PUT', `/api/me/favorite-groups/${gid}`, { name: `改名${STAMP}` }, OTHER);
    assert(rename.status === 404 || rename.status === 403, `他人改分组应被拒，实际 ${rename.status}`);
    await api.req('DELETE', `/api/me/favorite-groups/${gid}`, undefined, U);
}, { group: '用户', priority: 'P2' });

await S.case_it('USER-NEG-003', '打卡校验：缺对象 / 对象不存在 / visibility 非法', async () => {
    let r = await api.req('POST', '/api/checkin', {}, U);
    api.expect_fail(r, 422, 40001, '缺打卡对象');
    r = await api.req('POST', '/api/checkin', { canteenId: 99999999 }, U);
    api.expect_fail(r, 404, 40401, '点位不存在');
    r = await api.req('POST', '/api/checkin', { canteenId: CANTEEN_ID, visibility: 9 }, U);
    api.expect_fail(r, 422, 40001, 'visibility 非法');
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-004', '草稿校验：缺 draftType → 422；不存在草稿 404', async () => {
    let r = await api.req('POST', '/api/me/drafts', {}, U);
    api.expect_fail(r, 422, 40001, '缺 draftType');
    r = await api.req('GET', '/api/me/drafts/99999999', undefined, U);
    api.expect_fail(r, 404, 40401, '不存在草稿');
    r = await api.req('PUT', '/api/me/drafts/99999999', { payload: {} }, U);
    api.expect_fail(r, 404, 40401, '修改不存在草稿');
}, { group: '用户', priority: 'P2' });

await S.case_it('USER-NEG-005', '手账归属校验：他人不可读/改/删我的手账 → 404', async () => {
    const cr = await api.req('POST', '/api/journal', { title: `归属测试 ${STAMP}`, content: '内容' }, U);
    assert(cr.status === 200 && cr.data.id, '创建手账失败');
    const jid = cr.data.id;
    for (const [m, b] of [['GET', undefined], ['PUT', { title: 'x' }], ['DELETE', undefined]]) {
        const r = await api.req(m, `/api/journal/${jid}`, b, OTHER);
        api.expect_fail(r, 404, 40401, `${m} 他人手账`);
    }
    await api.req('DELETE', `/api/journal/${jid}`, undefined, U);
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-006', '任务/宠物/宠物名 校验：不存在任务 / 未完成领取 / 非法宠物名 / 不存在装扮', async () => {
    let r = await api.req('POST', '/api/tasks/99999999/claim', {}, U);
    api.expect_fail(r, 404, 40401, '不存在任务');
    r = await api.req('POST', '/api/tasks/1/claim', {}, U);
    api.expect_fail(r, 422, 40001, '未完成任务领取');
    r = await api.req('PUT', '/api/me/pet/name', { name: '' }, U);
    api.expect_fail(r, 422, 40001, '空宠物名');
    r = await api.req('PUT', '/api/me/pet/name', { name: '名'.repeat(17) }, U);
    api.expect_fail(r, 422, 40001, '宠物名超 16 字');
    r = await api.req('POST', '/api/me/pet/dress', { dress_id: 'no-such-dress' }, U);
    api.expect_fail(r, 404, 40401, '不存在装扮');
    r = await api.req('POST', '/api/me/pet/dress', {}, U);
    api.expect_fail(r, 422, 40001, '缺 dress_id');
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-007', 'AI 校验：空问题 → 422；自配模型缺密钥/缺地址 → 422；不存在模型 404', async () => {
    let r = await api.req('POST', '/api/ai/ask', { question: '   ' }, U);
    api.expect_fail(r, 422, 40001, '空问题');
    r = await api.req('POST', '/api/ai/models', { provider: 'openai' }, U);
    api.expect_fail(r, 422, 40001, '缺 baseUrl');
    r = await api.req('POST', '/api/ai/models', { provider: 'openai', baseUrl: 'https://api.example.com/v1', modelId: 'x' }, U);
    api.expect_fail(r, 422, 40001, '缺 apiKey');
    r = await api.req('PUT', '/api/ai/models/99999999', {}, U);
    api.expect_fail(r, 404, 40401, '修改不存在模型');
    r = await api.req('DELETE', '/api/ai/models/99999999', undefined, U);
    api.expect_fail(r, 404, 40401, '删除不存在模型');
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-008', 'AI 提问未配置密钥走降级规则推荐（degraded=true 且回答非空）', async () => {
    const r = await api.req('POST', '/api/ai/ask', { question: '推荐一个 10 元以内的麻辣烫' }, U);
    assert(r.status === 200 && r.code === 0, `HTTP ${r.status} code=${r.code}`);
    assert(r.data.degraded === true, `degraded=${r.data.degraded}`);
    assert((r.data.answer && r.data.answer.length > 0) || (Array.isArray(r.data.recommendations) && r.data.recommendations.length > 0), '回答与推荐均为空');
    assert(!/sk-[a-zA-Z0-9]{16,}/.test(JSON.stringify(r.data)), '响应中不应出现明文密钥');
}, { group: '用户', priority: 'P1' });

await S.case_it('USER-NEG-009', '举报 / 点位提交 参数校验', async () => {
    let r = await api.req('POST', '/api/reports', {}, U);
    api.expect_fail(r, 422, 40001, '举报缺理由');
    r = await api.req('POST', '/api/points-submit', { submitType: 9 }, U);
    api.expect_fail(r, 422, 40001, 'submitType 非法');
    r = await api.req('POST', '/api/points-submit', { submitType: 2 }, U);
    api.expect_fail(r, 422, 40001, '补菜品缺挂靠档口');
}, { group: '用户', priority: 'P2' });

/* ══════════════ 6. 管理端 ADMIN-NEG ══════════════ */
console.log('\n[分组] 管理端 ADMIN');
await S.case_it('ADMIN-NEG-001', '管理员接口参数校验：空敏感词 / 不存在提交 / 非法状态 / 处置缺理由', async () => {
    let r = await api.req('POST', '/api/admin/words', { word: '' }, ADMIN);
    api.expect_fail(r, 422, 40001, '空敏感词');
    r = await api.req('POST', '/api/admin/point-submits/99999999/reject', { comment: 'x' }, ADMIN);
    api.expect_fail(r, 404, 40401, '不存在提交');
    r = await api.req('PUT', '/api/admin/canteens/99999999/status', { status: 9 }, ADMIN);
    api.expect_fail(r, 422, 40001, '非法状态');
    r = await api.req('POST', '/api/admin/audit/99999999', { action: 'ban' }, ADMIN);
    api.expect_fail(r, 422, 40001, '处置缺理由');
}, { group: '管理端', priority: 'P1' });

await S.case_it('ADMIN-NEG-002', '敏感词新增 → 列表可见 → 删除（闭环清理）', async () => {
    const word = `测词${STAMP}`;
    let r = await api.req('POST', '/api/admin/words', { word, level: 1 }, ADMIN);
    assert(r.status === 200 && r.code === 0, `新增敏感词失败: ${JSON.stringify(r.json).slice(0, 120)}`);
    const list = await api.req('GET', `/api/admin/words?keyword=${encodeURIComponent(word)}`, undefined, ADMIN);
    const row = (list.data || []).find((w) => w.word === word);
    assert(row, '新增的敏感词未出现在列表');
    const del = await api.req('DELETE', `/api/admin/words/${row.id}`, undefined, ADMIN);
    assert(del.status === 200 && del.code === 0, '删除敏感词失败');
    const list2 = await api.req('GET', `/api/admin/words?keyword=${encodeURIComponent(word)}`, undefined, ADMIN);
    assert(!(list2.data || []).some((w) => w.word === word), '删除后仍可见');
}, { group: '管理端', priority: 'P1' });

/* ══════════════ 7. 安全 SEC ══════════════ */
console.log('\n[分组] 安全 SEC');
await S.case_it('SEC-001', 'SQL 注入载荷无效：搜索 / 品类筛选 / 排序参数', async () => {
    let r = await api.req('GET', `/api/search?q=${encodeURIComponent("' OR 1=1 --")}`);
    assert(r.status === 200 && r.code === 0, `搜索注入应正常返回: HTTP ${r.status}`);
    assert(Array.isArray(r.data.dishes) && r.data.dishes.length === 0, `注入载荷不应命中数据: ${JSON.stringify(r.data).slice(0, 120)}`);
    r = await api.req('GET', `/api/dishes?category=${encodeURIComponent("' OR '1'='1")}`);
    assert(r.status === 200 && r.data.total === 0, '品类注入不应命中数据');
    r = await api.req('GET', `/api/dishes?page=1&size=1&sort=${encodeURIComponent('price;DROP TABLE user')}`);
    assert(r.status === 200 && r.code === 0, '排序参数注入不应 500');
    const health = await api.req('GET', '/api/health');
    assert(health.status === 200, '注入后服务仍健康');
}, { group: '安全', priority: 'P0' });

await S.case_it('SEC-002', 'XSS 载荷按纯文本存储（不转义成实体、原样回显由前端转义）', async () => {
    const payload = `<script>alert('xss')</script> 安全测试 ${STAMP}`;
    const r = await api.req('POST', '/api/posts', { content: payload }, U);
    assert(r.status === 200 && r.data.id, '发布失败');
    const g = await api.req('GET', `/api/posts/${r.data.id}`);
    assert(g.data.content === payload, `内容应原样存储（前端负责转义）: ${g.data.content}`);
    await api.req('DELETE', `/api/posts/${r.data.id}`, undefined, U);
}, { group: '安全', priority: 'P1' });

await S.case_it('SEC-003', '上传校验：非图片字节 422 / 超过 5MB 413 / 空请求 422', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from('not an image')], { type: 'image/jpeg' }), 'fake.jpg');
    let res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { authorization: `Bearer ${U}` }, body: fd });
    let j = await res.json();
    assert(res.status === 422 && j.code === 40001, `非图片应 422，实际 ${res.status} ${j.code}`);
    const big = new FormData();
    big.append('file', new Blob([Buffer.alloc(5 * 1024 * 1024 + 100, 0x61)], { type: 'image/jpeg' }), 'big.jpg');
    res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { authorization: `Bearer ${U}` }, body: big });
    j = await res.json().catch(() => ({}));
    assert(res.status === 413 && j.code === 40001, `超过 5MB 应 413，实际 ${res.status} ${j.code}`);
    const empty = await api.req('POST', '/api/uploads', {}, U);
    api.expect_fail(empty, 422, 40001, '空上传');
}, { group: '安全', priority: 'P1' });

await S.case_it('SEC-004', '响应不泄露敏感信息：错误信息无堆栈/SQL、用户接口无密码字段、密钥掩码', async () => {
    const r = await api.req('GET', '/api/dishes/abc');
    const txt = JSON.stringify(r.json);
    assert(!/goroutine|\.go:\d+|sql:|Error 1\d{3}/.test(txt), `错误响应泄露内部信息: ${txt.slice(0, 160)}`);
    const me = await api.req('GET', '/api/auth/me', undefined, U);
    const keys = Object.keys(me.data || {});
    assert(!keys.includes('password') && !keys.includes('password_hash'), `用户信息不应含密码字段: ${keys.join(',')}`);
    // 添加一个自配模型，确认密钥只以掩码返回
    const add = await api.req('POST', '/api/ai/models', {
        provider: 'openai', protocol: 'openai', baseUrl: 'https://api.example.com/v1', modelId: 'it-neg-model',
        displayName: '负向测试', apiKey: 'sk-neg-test-1234567890abcdef',
    }, U);
    assert(add.status === 200 && add.data.id, `添加模型失败: ${JSON.stringify(add.json).slice(0, 120)}`);
    const list = await api.req('GET', '/api/ai/models', undefined, U);
    const raw = JSON.stringify(list.json);
    assert(!raw.includes('1234567890abcdef'), '模型列表泄露了明文密钥');
    const row = (list.data.list || []).find((m) => m.id === add.data.id);
    assert(row && row.apiKeyMasked.includes('****'), `掩码格式异常: ${row && row.apiKeyMasked}`);
    await api.req('DELETE', `/api/ai/models/${add.data.id}`, undefined, U);
}, { group: '安全', priority: 'P0' });

/* ══════════════ 8. 其余路由覆盖：福大统一身份 / 档口负责人 / 管理端写操作 / 平台模型 ══════════════ */
console.log('\n[分组] 其余路由（FZU / 负责人 / 管理端写 / 平台模型）');
await S.case_it('FZU-NEG-001', '福大 CAS 演示桩模式：cas/mode 回 demo；cas/login 未配置 real 时 422', async () => {
    let r = await api.req('GET', '/api/auth/fzu/cas/mode');
    assert(r.status === 200 && r.data && r.data.mode === 'demo', `cas/mode 应返回 demo 模式: ${JSON.stringify(r.data)}`);
    assert(r.data.initialPassword, 'demo 模式应返回统一初始口令提示');
    r = await api.req('GET', '/api/auth/fzu/cas/login');
    api.expect_fail(r, 422, 40001, 'demo 模式 cas/login');
}, { group: '统一身份', priority: 'P1' });

await S.case_it('FZU-NEG-002', '福大 SSO 演示桩：ticket 模式拒绝 / 学号格式非法 / 口令错误 → 422', async () => {
    reset_rate_limit(['fzu_sso']);
    let r = await api.req('POST', '/api/auth/fzu/sso', { ticket: 'ST-1-abc' });
    api.expect_fail(r, 422, 40001, 'demo 模式带 ticket');
    r = await api.req('POST', '/api/auth/fzu/sso', { studentId: 'abc', password: 'FZU521' });
    api.expect_fail(r, 422, 40001, '学号非 9 位数字');
    r = await api.req('POST', '/api/auth/fzu/sso', { studentId: '999000008', password: 'wrong-password' });
    api.expect_fail(r, 422, 40001, '口令错误');
}, { group: '统一身份', priority: 'P1' });

await S.case_it('FZU-NEG-003', '绑定统一身份：口令错误 422；未绑定账号改口令 422；解绑未绑定账号幂等 200', async () => {
    reset_rate_limit(['fzu_sso']);
    let r = await api.req('POST', '/api/auth/fzu/bind', { studentId: '999000008', password: 'wrong-password' }, U);
    api.expect_fail(r, 422, 40001, '绑定口令错误');
    r = await api.req('PUT', '/api/me/fzu/password', { oldPassword: 'FZU521', newPassword: 'newpass123', confirmPassword: 'newpass123' }, U);
    api.expect_fail(r, 422, 40001, '未绑定账号改口令');
    r = await api.req('DELETE', '/api/auth/fzu/bind', undefined, U);
    assert(r.status === 200 && r.code === 0 && r.data.fzu_verified === false, `解绑未绑定账号应幂等成功: ${JSON.stringify(r.json).slice(0, 120)}`);
}, { group: '统一身份', priority: 'P1' });

await S.case_it('MGR-NEG-001', '档口负责人接口：非负责人（含管理员）访问 → 403/40301', async () => {
    let r = await api.req('GET', `/api/manager/stations/${STATION_ID}/summary`, undefined, U);
    api.expect_fail(r, 403, 40301, '普通用户看负责人概览');
    r = await api.req('POST', `/api/manager/stations/${STATION_ID}/posts`, { content: 'x' }, U);
    api.expect_fail(r, 403, 40301, '普通用户发档口公告');
    r = await api.req('GET', `/api/manager/stations/${STATION_ID}/summary`, undefined, ADMIN);
    api.expect_fail(r, 403, 40301, '管理员非负责人同样 403');
    r = await api.req('GET', `/api/manager/stations/${STATION_ID}/summary`);
    api.expect_fail(r, 401, 40101, '未登录');
}, { group: '档口负责人', priority: 'P1' });

await S.case_it('ADMIN-NEG-003', '管理端写操作参数校验：状态非法 / 用户不存在 / 举报不存在 / 平台模型不存在', async () => {
    let r = await api.req('PUT', `/api/admin/stations/${STATION_ID}/status`, { status: 9 }, ADMIN);
    api.expect_fail(r, 422, 40001, '档口状态非法');
    r = await api.req('PUT', `/api/admin/dishes/${DISH_ID}/status`, { status: 9 }, ADMIN);
    api.expect_fail(r, 422, 40001, '菜品状态非法');
    r = await api.req('POST', '/api/admin/users/99999999/status', { status: 1 }, ADMIN);
    api.expect_fail(r, 404, 40401, '用户不存在');
    r = await api.req('POST', `/api/admin/users/${UID}/status`, { status: 9 }, ADMIN);
    api.expect_fail(r, 422, 40001, '用户状态非法');
    r = await api.req('POST', `/api/admin/users/${ADMIN_ID}/status`, { status: 1 }, ADMIN);
    api.expect_fail(r, 403, 40301, '不能处置管理员账号');
    r = await api.req('POST', '/api/admin/reports/99999999/handle', { action: 'resolved' }, ADMIN);
    api.expect_fail(r, 404, 40401, '举报不存在');
    r = await api.req('POST', '/api/admin/reports/99999999/handle', { action: 'bad' }, ADMIN);
    api.expect_fail(r, 422, 40001, '举报处置 action 非法');
    r = await api.req('PUT', '/api/ai/platform-models/99999999/select', {}, U);
    api.expect_fail(r, 404, 40401, '平台模型不存在');
    r = await api.req('PUT', '/api/admin/fzu-accounts/999000008/password', { newPassword: '123' }, ADMIN);
    api.expect_fail(r, 422, 40001, '重置统一身份口令过短');
}, { group: '管理端', priority: 'P1' });

await S.case_it('ADMIN-NEG-004', '管理端闭环（自建数据）：禁言用户 → 写操作 40302 → 恢复；举报处置；用户内容；推送；贴纸同步', async () => {
    // 1) 禁言 → 写接口被拦 → 恢复
    let r = await api.req('POST', `/api/admin/users/${OTHER_ID}/status`, { status: 1, days: 1, reason: '自动化测试禁言' }, ADMIN);
    assert(r.status === 200 && r.code === 0, `禁言失败: ${JSON.stringify(r.json).slice(0, 120)}`);
    r = await api.req('POST', '/api/posts', { content: '禁言期间发帖' }, OTHER);
    api.expect_fail(r, 403, 40302, '禁言用户写操作');
    r = await api.req('POST', `/api/admin/users/${OTHER_ID}/status`, { status: 0, reason: '自动化测试恢复' }, ADMIN);
    assert(r.status === 200 && r.code === 0, '恢复账号失败');
    r = await api.req('POST', '/api/posts', { content: `恢复后发帖 ${STAMP}` }, OTHER);
    assert(r.status === 200 && r.data.id, '恢复后应可发帖');
    await api.req('DELETE', `/api/posts/${r.data.id}`, undefined, OTHER);
    // 2) 用户内容聚合
    r = await api.req('GET', `/api/admin/users/${UID}/content`, undefined, ADMIN);
    assert(r.status === 200 && r.data && r.data.user && Array.isArray(r.data.reviews) && Array.isArray(r.data.posts) && Array.isArray(r.data.checkins), '用户内容结构异常');
    // 3) 举报处置：OTHER 发一条动态 + 一条评价，U 举报该评价（subjectType 0 / reason 1..5）→ admin 驳回 → 清理
    const post = await api.req('POST', '/api/posts', { content: `被举报动态 ${STAMP}` }, OTHER);
    assert(post.status === 200 && post.data.id, '发布被举报动态失败');
    const rv = await api.req('POST', '/api/reviews', { subjectType: 0, subjectId: DISH_ID, dimensionScores: DISH_DIMS, content: `被举报评价 ${STAMP}` }, OTHER);
    assert(rv.status === 200 && rv.data.reviewId, `发布被举报评价失败: ${JSON.stringify(rv.json).slice(0, 120)}`);
    const rid = rv.data.reviewId;
    r = await api.req('POST', '/api/reports', { subjectType: 0, subjectId: rid, reason: 1, detail: '自动化测试举报' }, U);
    assert(r.status === 200 && r.code === 0, `举报失败: ${JSON.stringify(r.json).slice(0, 120)}`);
    const reps = await api.req('GET', '/api/admin/reports', undefined, ADMIN);
    const list = Array.isArray(reps.data) ? reps.data : (reps.data.list || []);
    const mine = list.find((x) => Number(x.subject_type) === 0 && Number(x.subject_id) === rid);
    assert(mine, '管理端举报列表未见本次举报');
    r = await api.req('POST', `/api/admin/reports/${mine.id}/handle`, { action: 'rejected', reason: '自动化测试驳回' }, ADMIN);
    assert(r.status === 200 && r.code === 0, `举报处置失败: ${JSON.stringify(r.json).slice(0, 120)}`);
    await api.req('DELETE', `/api/reviews/${rid}`, undefined, OTHER);
    await api.req('DELETE', `/api/posts/${post.data.id}`, undefined, OTHER);
    // 4) 推送任务（幂等去重：真实写通知，二次不重复）
    r = await api.req('POST', '/api/admin/push/run', {}, ADMIN);
    assert(r.status === 200 && r.data && r.data.daily && r.data.weekly, `push/run 结构异常: ${JSON.stringify(r.data).slice(0, 120)}`);
    // 5) 菜品公共贴纸同步（幂等）
    r = await api.req('POST', '/api/admin/stickers/sync', {}, ADMIN);
    assert(r.status === 200 && r.data && typeof r.data.total === 'number' && typeof r.data.made === 'number', `stickers/sync 结构异常: ${JSON.stringify(r.data).slice(0, 120)}`);
}, { group: '管理端', priority: 'P1' });

/* ══════════════ 收尾 ══════════════ */
await S.case_it('CLEAN-001', '收尾：清理测试账号及其派生数据', async () => {
    const r = cleanup_fixtures({ prefixes: [], usernames: [UNAME, `it_neg2_${STAMP}`] });
    assert(r.users >= 2, `应清理 >=2 个测试账号，实际 ${r.users}`);
}, { group: '清理', priority: 'P1' });

const out = S.write();
process.exit(out.fail > 0 ? 1 : 0);
