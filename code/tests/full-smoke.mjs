/**
 * 大福食刻 · 全量功能冒烟测试（full-smoke.mjs）
 *
 * 目标：把 131 个端点全部真实打一遍，产出一份可读的通过/失败清单。
 * 与 api-integration.test.mjs 的分工：
 *   - api-integration 深测 35 条业务链（含数据一致性断言）
 *   - 本脚本广测全量端点（可达性 + 响应信封 + 关键字段），找出「哪些接口根本不能用」
 *
 * 运行：
 *   node full-smoke.mjs                 # 默认 http://localhost:8095
 *   LB_BASE=http://localhost:3000 node full-smoke.mjs
 *
 * 前置：docker compose up -d，且后端 DEBUG=true（验证码要读明文 debugCode）
 * 副作用：注册一个临时账号 it_smoke_<随机>，结束时尽力清理；不修改种子数据。
 */

const BASE = process.env.LB_BASE || 'http://localhost:8095';
const TEST_USER = `it_smoke_${Date.now().toString(36)}`;
const TEST_PWD = 'it123456';

const results = [];
let pass = 0, fail = 0, skip = 0;

/** 记录一条结果 */
function rec(group, name, ok, note = '') {
    results.push({ group, name, ok, note });
    if (ok === 'skip') { skip++; console.log(`  [SKIP] ${name}${note ? ' — ' + note : ''}`); }
    else if (ok) { pass++; console.log(`  [PASS] ${name}`); }
    else { fail++; console.log(`  [FAIL] ${name} -> ${String(note).slice(0, 150)}`); }
}

/** 原始请求，返回 {status, code, data, msg} */
async function req(method, path, body, token, opts = {}) {
    const headers = { ...(opts.form ? {} : { 'content-type': 'application/json' }) };
    if (token) headers.authorization = `Bearer ${token}`;
    let payload;
    if (opts.form) payload = opts.form;
    else if (body !== undefined) payload = JSON.stringify(body);
    const r = await fetch(`${BASE}${path}`, { method, headers, body: payload });
    const text = await r.text();
    let j = {};
    try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 200) }; }
    return { status: r.status, code: j.code, data: j.data, msg: j.msg, json: j };
}

/** 取验证码明文（依赖 DEBUG=true） */
async function captcha() {
    const { data } = await req('GET', '/api/auth/captcha');
    if (!data || !data.captchaId || !data.debugCode) {
        throw new Error('验证码缺 debugCode —— 后端必须以 DEBUG=true 启动');
    }
    return { captchaId: data.captchaId, captchaCode: data.debugCode };
}

let USER = '', ADMIN = '';

/** 期望成功（code===0）*/
async function expect_ok(group, method, path, body, token, opts) {
    const label = `${method} ${path}`;
    try {
        const r = await req(method, path, body, token, opts);
        if (r.status === 200 && r.code === 0) { rec(group, label, true); return r.data; }
        rec(group, label, false, `HTTP ${r.status} code=${r.code} ${r.msg || ''}`);
        return null;
    } catch (e) {
        rec(group, label, false, e.message);
        return null;
    }
}

/** 期望特定 HTTP 状态（用于鉴权/校验负向用例）*/
async function expect_status(group, method, path, want, body, token) {
    const label = `${method} ${path} (期望 ${want})`;
    try {
        const r = await req(method, path, body, token);
        if (r.status === want) { rec(group, label, true); return true; }
        rec(group, label, false, `实际 HTTP ${r.status} code=${r.code}`);
        return false;
    } catch (e) {
        rec(group, label, false, e.message);
        return false;
    }
}

/* ══════════════════════════════════════════════════════════
   0. 准备：登录 / 注册
   ══════════════════════════════════════════════════════════ */
console.log(`\n=== 大福食刻 全量功能冒烟 ===\nBASE=${BASE}\n`);

console.log('【0】准备阶段');
try {
    const cap = await captcha();
    const r = await req('POST', '/api/auth/register', { username: TEST_USER, password: TEST_PWD, nickname: '冒烟测试', ...cap });
    if (r.status === 200 && r.data && r.data.token) { USER = r.data.token; rec('0.准备', '注册临时测试账号', true); }
    else rec('0.准备', '注册临时测试账号', false, `HTTP ${r.status} ${r.msg || ''}`);
} catch (e) { rec('0.准备', '注册临时测试账号', false, e.message); }

try {
    const cap = await captcha();
    const r = await req('POST', '/api/auth/login', { username: 'admin', password: process.env.DAFU_ADMIN_PASSWORD || 'admin123', ...cap });
    if (r.status === 200 && r.data && r.data.token) { ADMIN = r.data.token; rec('0.准备', '管理员登录', true); }
    else rec('0.准备', '管理员登录', false, `HTTP ${r.status} ${r.msg || ''}`);
} catch (e) { rec('0.准备', '管理员登录', false, e.message); }

/* ══════════════════════════════════════════════════════════
   1. 健康与鉴权
   ══════════════════════════════════════════════════════════ */
console.log('\n【1】健康与鉴权');
await expect_ok('1.鉴权', 'GET', '/api/health');

/* ══════════════════════════════════════════════════════════
   2. 公开内容（无需登录）
   ══════════════════════════════════════════════════════════ */
console.log('\n【2】公开内容');
const canteens = await expect_ok('2.公开', 'GET', '/api/canteens');
await expect_ok('2.公开', 'GET', '/api/points');
await expect_ok('2.公开', 'GET', '/api/points/map');
await expect_ok('2.公开', 'GET', '/api/stations');
await expect_ok('2.公开', 'GET', '/api/dishes');
await expect_ok('2.公开', 'GET', '/api/categories');
const search_users = await expect_ok('2.公开', 'GET', '/api/search?q=' + encodeURIComponent('管理员'));
rec('2.公开', 'GET /api/search 含 users 分组', Array.isArray(search_users && search_users.users),
    search_users ? `users=${(search_users.users || []).length}` : '无响应');
if (search_users && search_users.users && search_users.users.length) {
    await expect_ok('2.公开', 'GET', `/api/users/${search_users.users[0].id}/follows`);
}
await expect_ok('2.公开', 'GET', '/api/search?q=饭');
await expect_ok('2.公开', 'GET', '/api/search/hot');
await expect_ok('2.公开', 'GET', '/api/recommendations');
await expect_ok('2.公开', 'GET', '/api/rankings');
await expect_ok('2.公开', 'GET', '/api/dimensions?type=0');
await expect_ok('2.公开', 'GET', '/api/filters/options');
await expect_ok('2.公开', 'GET', '/api/filters/keywords');
await expect_ok('2.公开', 'GET', '/api/reviews?page=1&size=5');
await expect_ok('2.公开', 'GET', '/api/community/feed');
await expect_ok('2.公开', 'GET', '/api/posts');
await expect_ok('2.公开', 'GET', '/api/pet/community', undefined, USER);

// 详情类：先从列表取 id
const canteenList = Array.isArray(canteens) ? canteens : (canteens && canteens.list) || [];
const CID = canteenList.length ? canteenList[0].id : null;
if (CID) {
    await expect_ok('2.公开', 'GET', `/api/canteens/${CID}`);
    await expect_ok('2.公开', 'GET', `/api/points/${CID}`);
    await expect_ok('2.公开', 'GET', `/api/points/${CID}/reviews`);
} else rec('2.公开', '点位详情（无可用 id）', 'skip', 'canteens 列表为空');

const dishes = await expect_ok('2.公开', 'GET', '/api/dishes?page=1&size=5');
const dishList = Array.isArray(dishes) ? dishes : (dishes && dishes.list) || [];
const DID = dishList.length ? dishList[0].id : null;
if (DID) await expect_ok('2.公开', 'GET', `/api/dishes/${DID}`);
else rec('2.公开', '菜品详情（无可用 id）', 'skip', 'dishes 列表为空');

const stations = await expect_ok('2.公开', 'GET', '/api/stations');
const stList = Array.isArray(stations) ? stations : (stations && stations.list) || [];
const SID = stList.length ? stList[0].id : null;
if (SID) {
    await expect_ok('2.公开', 'GET', `/api/stations/${SID}`);
    // 对比接口要求 2~4 个 id，不足 2 个时补第二个
    const SID2 = stList[1] ? stList[1].id : SID;
    if (SID2 !== SID) await expect_ok('2.公开', 'GET', `/api/stations/compare?ids=${SID},${SID2}`);
    else rec('2.公开', 'GET /api/stations/compare（档口不足 2 个）', 'skip', '至少需要 2 个档口');
} else rec('2.公开', '档口详情（无可用 id）', 'skip', 'stations 列表为空');

const reviews = await expect_ok('2.公开', 'GET', '/api/reviews?page=1&size=5');
const rvList = Array.isArray(reviews) ? reviews : (reviews && reviews.list) || [];
const RID = rvList.length ? rvList[0].id : null;
if (RID) {
    await expect_ok('2.公开', 'GET', `/api/reviews/${RID}`);
    await expect_ok('2.公开', 'GET', `/api/reviews/${RID}/comments`);
} else rec('2.公开', '评价详情（无可用 id）', 'skip', 'reviews 列表为空');

/* ══════════════════════════════════════════════════════════
   3. 鉴权负向（未登录应 401）
   ══════════════════════════════════════════════════════════ */
console.log('\n【3】鉴权负向');
await expect_status('3.鉴权负向', 'GET', '/api/auth/me', 401);
await expect_status('3.鉴权负向', 'GET', '/api/me/reviews', 401);
await expect_status('3.鉴权负向', 'GET', '/api/me/favorites', 401);
await expect_status('3.鉴权负向', 'GET', '/api/me/pet', 401);
await expect_status('3.鉴权负向', 'GET', '/api/notifications', 401);
await expect_status('3.鉴权负向', 'POST', '/api/reviews', 401, {});
await expect_status('3.鉴权负向', 'GET', '/api/admin/dashboard', 401);

/* ══════════════════════════════════════════════════════════
   4. 用户自己的数据（登录态）
   ══════════════════════════════════════════════════════════ */
console.log('\n【4】用户数据');
await expect_ok('4.用户', 'GET', '/api/auth/me', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/reviews', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/favorites', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/favorite-groups', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/point-submits', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/reports', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/stats', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/privacy', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/follows', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/drafts', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/tasks', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/pet', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/taste-profile', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/notifications', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/ai/models', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/ai/providers', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/ai/history', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/signin/status', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/checkin', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/checkin/calendar?month=' + new Date().toISOString().slice(0, 7), undefined, USER);
await expect_ok('4.用户', 'GET', '/api/checkin/stats', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/journal', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/stickers', undefined, USER);
await expect_ok('4.用户', 'GET', '/api/me/export', undefined, USER);

/* ══════════════════════════════════════════════════════════
   5. 写操作闭环（含清理）
   ══════════════════════════════════════════════════════════ */
console.log('\n【5】写操作');

// 收藏 → 查询 → 取消（字段名 subjectType；类型 0 点位）
if (CID) {
    await expect_ok('5.写', 'POST', '/api/favorites', { subjectType: 0, subjectId: CID, listType: 1 }, USER);
    await expect_ok('5.写', 'GET', `/api/favorites/status?targetType=0&targetId=${CID}`, undefined, USER);
    await expect_ok('5.写', 'DELETE', `/api/favorites/0/${CID}`, undefined, USER);
}

// 签到
await expect_ok('5.写', 'POST', '/api/signin', {}, USER);

// 草稿 → 改 → 删
const draft = await expect_ok('5.写', 'POST', '/api/me/drafts', { draftType: 1, payload: { title: '冒烟草稿' } }, USER);
if (draft && draft.id) {
    await expect_ok('5.写', 'GET', `/api/me/drafts/${draft.id}`, undefined, USER);
    await expect_ok('5.写', 'PUT', `/api/me/drafts/${draft.id}`, { payload: { title: '冒烟草稿改' } }, USER);
    await expect_ok('5.写', 'DELETE', `/api/me/drafts/${draft.id}`, undefined, USER);
}

// 收藏分组 → 改 → 删
const grp = await expect_ok('5.写', 'POST', '/api/me/favorite-groups', { name: '冒烟分组' }, USER);
if (grp && grp.id) {
    await expect_ok('5.写', 'PUT', `/api/me/favorite-groups/${grp.id}`, { name: '冒烟分组改' }, USER);
    await expect_ok('5.写', 'DELETE', `/api/me/favorite-groups/${grp.id}`, undefined, USER);
}

// 评价发布 → 点赞 → 投票 → 评论 → 举报 → 申诉 → 删除
if (CID) {
    // 维度按点位实际类型查（/api/dimensions?type=N），键用 d.key 提交
    const ct = canteenList[0].type !== undefined ? Number(canteenList[0].type) : 0;
    const dims = await expect_ok('5.写', 'GET', `/api/dimensions?type=${ct}`);
    const dimList = Array.isArray(dims) ? dims : (dims && dims.list) || [];
    const scores = {};
    for (const d of dimList) {
        if (d && d.key) scores[d.key] = 5;
    }
    const review = await expect_ok('5.写', 'POST', '/api/reviews', {
        subjectType: 0, subjectId: CID, content: '冒烟测试评价内容，口味不错环境安静。', dimensionScores: scores,
    }, USER);
    if (review && review.id) {
        const NID = review.id;
        await expect_ok('5.写', 'POST', `/api/reviews/${NID}/like`, {}, USER);
        await expect_ok('5.写', 'POST', `/api/reviews/${NID}/vote`, {}, USER);
        await expect_ok('5.写', 'GET', `/api/reviews/${NID}/vote-status`, undefined, USER);
        await expect_ok('5.写', 'POST', `/api/reviews/${NID}/comments`, { content: '冒烟评论' }, USER);
        await expect_ok('5.写', 'POST', '/api/reports', { targetType: 'review', targetId: NID, reason: '冒烟举报原因' }, USER);
        await expect_ok('5.写', 'POST', `/api/reviews/${NID}/appeal`, { reason: '冒烟申诉' }, USER);
        await expect_ok('5.写', 'PUT', `/api/reviews/${NID}`, { content: '冒烟测试评价已修改内容。' }, USER);
        await expect_ok('5.写', 'DELETE', `/api/reviews/${NID}`, undefined, USER);
    }
}

// 动态发布 → 点赞 → 评论 → 删
const post = await expect_ok('5.写', 'POST', '/api/posts', { content: '冒烟测试动态' }, USER);
if (post && post.id) {
    await expect_ok('5.写', 'GET', `/api/posts/${post.id}`);
    await expect_ok('5.写', 'POST', `/api/posts/${post.id}/like`, {}, USER);
    await expect_ok('5.写', 'POST', `/api/posts/${post.id}/comments`, { content: '冒烟动态评论' }, USER);
    await expect_ok('5.写', 'PUT', `/api/posts/${post.id}`, { content: '冒烟测试动态改' }, USER);
    await expect_ok('5.写', 'DELETE', `/api/posts/${post.id}`, undefined, USER);
}

// 打卡 → 详情 → 删
if (CID) {
    const ci = await expect_ok('5.写', 'POST', '/api/checkin', { canteenId: CID, content: '冒烟打卡' }, USER);
    if (ci && ci.checkinId) {
        await expect_ok('5.写', 'GET', `/api/checkin/${ci.checkinId}`, undefined, USER);
        await expect_ok('5.写', 'DELETE', `/api/checkin/${ci.checkinId}`, undefined, USER);
    }
}

// 手账：建 → 查 → 改 → 删
const jr = await expect_ok('5.写', 'POST', '/api/journal', { title: '冒烟手账', content: '内容' }, USER);
if (jr && jr.id) {
    await expect_ok('5.写', 'GET', `/api/journal/${jr.id}`, undefined, USER);
    await expect_ok('5.写', 'PUT', `/api/journal/${jr.id}`, { title: '冒烟手账改' }, USER);
    await expect_ok('5.写', 'DELETE', `/api/journal/${jr.id}`, undefined, USER);
}

// AI 提问（走降级）
await expect_ok('5.写', 'POST', '/api/ai/ask', { question: '今天吃什么好？' }, USER);

// 宠物：改名 → 喂食 → 装扮（装扮需传 dress_id）
await expect_ok('5.写', 'PUT', '/api/me/pet/name', { name: '冒烟福宝' }, USER);
await expect_ok('5.写', 'POST', '/api/me/pet/feed', {}, USER);
const petInfo = await expect_ok('5.写', 'GET', '/api/me/pet', undefined, USER);
const dressList = (petInfo && (petInfo.dresses || petInfo.ownedDresses || petInfo.wardrobe)) || [];
const dressId = Array.isArray(dressList) && dressList.length
    ? (typeof dressList[0] === 'object' ? (dressList[0].id || dressList[0].dressId) : dressList[0])
    : null;
if (dressId) {
    // 装扮购买受金币约束（新账号金币不足会被 422 拒绝）——这是业务规则不是缺陷，
    // 因此这里只断言「接口有响应且给出明确业务提示」，不要求穿戴成功
    const r = await req('POST', '/api/me/pet/dress', { dress_id: String(dressId) }, USER);
    if (r.status === 200 || (r.status === 422 && /金币不足/.test(r.msg || ''))) {
        rec('5.写', 'POST /api/me/pet/dress（金币约束生效）', true);
    } else {
        rec('5.写', 'POST /api/me/pet/dress', false, `HTTP ${r.status} ${r.msg || ''}`);
    }
} else rec('5.写', 'POST /api/me/pet/dress', 'skip', '无已拥有装扮（装扮需金币购买，属正常业务约束）');

// 通知已读
await expect_ok('5.写', 'POST', '/api/notifications/read', {}, USER);

// 隐私设置（至少提交一项；字段见 settings.service DEFAULTS）
await expect_ok('5.写', 'PUT', '/api/me/privacy', { behavior_analysis_allowed: 1 }, USER);

/* ══════════════════════════════════════════════════════════
   6. 抠图链路（真实打 matting 服务）
   ══════════════════════════════════════════════════════════ */
console.log('\n【6】抠图 / 贴纸链路');
try {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const coverDir = path.resolve(process.cwd(), '../backend/assets/covers/cover/202610');
    const names = await fs.readdir(coverDir);
    const pick = names.find(n => /\.(png|jpg|jpeg|webp)$/i.test(n));
    if (!pick) throw new Error('封面目录无可用图片');
    const buf = await fs.readFile(path.join(coverDir, pick));
    const fd = new FormData();
    fd.append('image', new Blob([buf], { type: 'image/png' }), pick);
    const r = await fetch(`${BASE}/api/stickers/extract`, {
        method: 'POST',
        headers: { authorization: `Bearer ${USER}` },
        body: fd,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 200 && j.code === 0 && j.data && j.data.url) {
        rec('6.抠图', `POST /api/stickers/extract（源图 ${pick}）`, true);
        rec('6.抠图', `返回贴纸 URL: ${j.data.url}`, true);
        if (j.data.id) await expect_ok('6.抠图', 'DELETE', `/api/stickers/${j.data.id}`, undefined, USER);
    } else {
        rec('6.抠图', `POST /api/stickers/extract（源图 ${pick}）`, false, `HTTP ${r.status} code=${j.code} ${j.msg || ''}`);
    }
} catch (e) {
    rec('6.抠图', 'POST /api/stickers/extract', false, e.message);
}

/* ══════════════════════════════════════════════════════════
   7. 管理后台（需管理员）
   ══════════════════════════════════════════════════════════ */
console.log('\n【7】管理后台');
if (ADMIN) {
    await expect_ok('7.管理', 'GET', '/api/admin/dashboard', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/audit/pending', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/point-submits', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/canteens', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/stations', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/dishes', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/users', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/reports', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/reviews', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/checkins', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/words', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/dimensions', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/filter-groups', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/filter-options', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/filter-presets', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/ai-providers', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/platform-models', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/community/posts', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/posts', undefined, ADMIN);
    await expect_ok('7.管理', 'GET', '/api/admin/fzu-accounts', undefined, ADMIN);
    // 非破坏性维护动作
    await expect_ok('7.管理', 'POST', '/api/admin/maintenance/recalc', {}, ADMIN);
    // 普通用户访问管理员接口应 403
    await expect_status('7.管理', 'GET', '/api/admin/dashboard', 403, undefined, USER);
} else {
    rec('7.管理', '管理员接口（无 token）', 'skip', '管理员登录失败');
}

/* ══════════════════════════════════════════════════════════
   8. 清理：删除临时账号
   ══════════════════════════════════════════════════════════ */
console.log('\n【8】清理');
// 删除本人数据（需 scopes 数组 + confirm 显式确认）
await expect_ok('8.清理', 'DELETE', '/api/me/data', { scopes: ['all'], confirm: true }, USER);
// 账号行本身不在 /me/data 的删除范围内：再用夹具清理工具删掉临时账号，避免 it_smoke_* 越积越多
try {
    const { cleanup_fixtures } = await import('./_fixture-cleanup.mjs');
    const r = cleanup_fixtures({ prefixes: [], usernames: [TEST_USER] });
    rec('8.清理', `删除临时账号 ${TEST_USER}`, r.users >= 1, `users=${r.users}`);
} catch (e) {
    rec('8.清理', '删除临时账号（docker 不可用，跳过）', 'skip', String(e && e.message).slice(0, 80));
}

/* ══════════════════════════════════════════════════════════
   汇总
   ══════════════════════════════════════════════════════════ */
console.log('\n' + '═'.repeat(60));
console.log(`总计 ${pass + fail + skip} 项：通过 ${pass} / 失败 ${fail} / 跳过 ${skip}`);
console.log('═'.repeat(60));

if (fail > 0) {
    console.log('\n失败明细：');
    for (const r of results.filter(x => x.ok === false)) {
        console.log(`  ✗ [${r.group}] ${r.name}`);
        if (r.note) console.log(`      ${r.note}`);
    }
}

// 写报告
const fs2 = await import('node:fs/promises');
const reportDir = new URL('./report/', import.meta.url);
await fs2.mkdir(reportDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const md = [
    `# 全量功能测试报告`,
    ``,
    `- 时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
    `- 目标：${BASE}`,
    `- 结果：**通过 ${pass} / 失败 ${fail} / 跳过 ${skip}**`,
    ``,
    `## 明细`,
    ``,
    `| 分组 | 用例 | 结果 | 备注 |`,
    `|--|--|--|--|`,
    ...results.map(r => `| ${r.group} | ${r.name} | ${r.ok === 'skip' ? '⏭ 跳过' : r.ok ? '✅ 通过' : '❌ 失败'} | ${(r.note || '').replace(/\|/g, '\\|')} |`),
    ``,
    `## 失败清单`,
    ``,
    fail === 0 ? '无失败项。' : results.filter(x => x.ok === false).map(r => `- **[${r.group}]** ${r.name}\n  - \`${r.note}\``).join('\n'),
    ``,
].join('\n');
const outFile = new URL(`full-smoke-${stamp}.md`, reportDir);
await fs2.writeFile(outFile, md, 'utf8');
console.log(`\n报告已写入：${outFile.pathname}`);

process.exit(fail > 0 ? 1 : 0);
