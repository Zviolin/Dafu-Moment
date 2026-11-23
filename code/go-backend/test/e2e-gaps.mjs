import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const FE = process.env.FE_URL || 'http://127.0.0.1:8095';
const COVERS = process.env.COVERS_DIR || path.resolve(import.meta.dirname, '../../backend/assets/covers/cover/202610');
const TAG = Date.now().toString(36).slice(-6);
const MOCK_PORT = Number(process.env.MOCK_PORT || 9011);
let pass = 0, fail = 0;
const results = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`✅ ${name}`); results.push({ name, ok: true }); }
  else { fail++; console.log(`❌ ${name} ${detail}`); results.push({ name, ok: false, detail }); }
  return cond;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(p, { method = 'GET', body, token, form, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = 'Bearer ' + token;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(BASE + p, { method, headers: h, body: payload });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* binary */ }
  return { status: r.status, body: json, text };
}
function sql(q) {
  return execFileSync('docker', ['exec', 'dafu-mysql', 'sh', '-c',
    `mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" -N -e "USE dafu; ${q}"`], { encoding: 'utf8' });
}
function redisGet(k) {
  return execFileSync('docker', ['exec', 'dafu-redis', 'redis-cli', 'GET', k], { encoding: 'utf8' }).trim();
}
async function adminLogin() {
  const c = await api('/api/auth/captcha');
  const id = c.body.data.captchaId;
  const code = redisGet('captcha:' + id);
  const r = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123', captchaId: id, captchaCode: code } });
  return r.body.data?.token;
}
async function sso(studentId) {
  const r = await api('/api/auth/fzu/sso', { method: 'POST', body: { studentId, password: 'FZU521' } });
  return { token: r.body.data?.token, user: r.body.data?.user, code: r.body.code };
}

/* ---------------- mock LLM ---------------- */
const mock = http.createServer((req, res) => {
  let data = '';
  req.on('data', (d) => (data += d));
  req.on('end', () => {
    const json = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    if (req.url.endsWith('/chat/completions')) {
      return json({ choices: [{ message: { role: 'assistant', content: 'MOCK_OPENAI_OK' } }] });
    }
    if (req.url.endsWith('/messages')) {
      return json({ content: [{ type: 'text', text: 'MOCK_ANTHROPIC_OK' }] });
    }
    res.statusCode = 404; json({ error: 'not found' });
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '0.0.0.0', r));

const cleanup = { models: [], platform: [], reviews: [], words: [], canteens: [], stations: [], dishes: [], sticker: null, convQuestions: [] };
let admin, userA, userB, userBId, maxNotifId = 0, startNotifId = 0;

try {
  startNotifId = Number(sql('SELECT IFNULL(MAX(id),0) FROM notification;').trim());
  admin = await adminLogin();
  check('管理员登录', !!admin);
  const a = await sso('999000008');
  userA = a.token;
  check('演示用户登录', !!userA);
  const b = await sso('999000009');
  userB = b.token;
  userBId = b.user?.id;
  check('限流测试用户登录', !!userB);

  /* ---------- 1. 图片上传 / MinIO ---------- */
  const jpgs = fs.readdirSync(COVERS).filter((f) => f.endsWith('.jpg')).slice(0, 12);
  let upload = null;
  for (const f of jpgs) {
    const buf = fs.readFileSync(path.join(COVERS, f));
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'image/jpeg' }), f);
    form.append('scene', 'cover');
    const r = await api('/api/uploads', { method: 'POST', form, token: userA });
    if (r.body?.code === 0) { upload = { ...r.body.data, buf, f }; break; }
    if (r.body?.code === 40402) { console.log(`  ${f} 命中判重池，换下一张`); continue; }
    check('图片上传意外错误', false, JSON.stringify(r.body));
    break;
  }
  check('图片上传成功', !!upload, '所有候选都判重');
  if (upload) {
    const got = await fetch(`${FE}/img/${upload.objectKey}`);
    const bytes = Buffer.from(await got.arrayBuffer());
    check('MinIO 回读 200', got.status === 200, `status=${got.status}`);
    check('回读内容类型 jpeg', (got.headers.get('content-type') || '').includes('image/jpeg'), got.headers.get('content-type'));
    check('回读字节一致', bytes.length === upload.buf.length, `${bytes.length}/${upload.buf.length}`);
    const dupForm = new FormData();
    dupForm.append('file', new Blob([upload.buf], { type: 'image/jpeg' }), upload.f);
    const dup = await api('/api/uploads', { method: 'POST', form: dupForm, token: userA });
    check('重复图片判重 409/40402', dup.status === 409 && dup.body?.code === 40402, JSON.stringify(dup.body));
    const big = Buffer.alloc(6 * 1024 * 1024, 1);
    const bigForm = new FormData();
    bigForm.append('file', new Blob([big], { type: 'image/jpeg' }), 'big.jpg');
    const bigRes = await api('/api/uploads', { method: 'POST', form: bigForm, token: userA });
    check('超过 5MB 拒绝 413/40001', bigRes.status === 413 && bigRes.body?.code === 40001, `${bigRes.status} ${bigRes.text.slice(0, 80)}`);
  }

  /* ---------- 2. 贴纸抠图实际出图 ---------- */
  let sticker = null;
  for (const f of jpgs.slice(0, 6)) {
    const buf = fs.readFileSync(path.join(COVERS, f));
    const form = new FormData();
    form.append('image', new Blob([buf], { type: 'image/jpeg' }), f);
    const r = await api('/api/stickers/extract', { method: 'POST', form, token: userA, headers: { 'x-timeout': '60' } });
    if (r.body?.code === 0) { sticker = { ...r.body.data, f }; break; }
    console.log(`  ${f} 抠图未成功：${r.body?.code} ${r.body?.msg}`);
  }
  check('抠图实际出图', !!sticker, '候选图均无可抠主体');
  if (sticker) {
    cleanup.sticker = sticker.id;
    const got = await fetch(`${FE}${sticker.url}`);
    const bytes = Buffer.from(await got.arrayBuffer());
    check('贴纸图回读 200/png', got.status === 200 && (got.headers.get('content-type') || '').includes('image/png'), `${got.status}`);
    check('贴纸图大于 2KB', bytes.length > 2000, `${bytes.length}`);
    const list = await api('/api/stickers', { token: userA });
    const found = (list.body?.data || []).find((s) => s.id === sticker.id);
    check('贴纸列表包含新贴纸', !!found, `id=${sticker.id}`);
    const del = await api(`/api/stickers/${sticker.id}`, { method: 'DELETE', token: userA });
    check('删除贴纸', del.body?.code === 0);
    const gone = await fetch(`${FE}${sticker.url}`);
    check('删除后对象不可读', gone.status === 404, `status=${gone.status}`);
  }

  /* ---------- 3. AI 全链路（OpenAI / Anthropic / 平台托管 / 降级） ---------- */
  const providers = await api('/api/ai/providers', { token: userA });
  const provider = providers.body.data[0].providerKey; // openai
  const probe = await api('/api/ai/models/test', {
    method: 'POST', token: userA,
    body: { provider, protocol: 'openai', baseUrl: `http://host.docker.internal:${MOCK_PORT}/v1`, modelId: 'mock-1', apiKey: 'sk-mock' },
  });
  check('模型连通性测试 ok', probe.body?.data?.ok === true, JSON.stringify(probe.body).slice(0, 160));

  const addUserModel = async (protocol, base, modelId) => {
    const r = await api('/api/ai/models', {
      method: 'POST', token: userA,
      body: { provider, protocol, baseUrl: base, modelId, displayName: 'MOCK-' + protocol, apiKey: 'sk-mock' },
    });
    if (r.body?.data?.id) cleanup.models.push(r.body.data.id);
    return r;
  };
  const ask = async (q) => api('/api/ai/ask', { method: 'POST', token: userA, body: { question: q } });
  const q1 = `测试AI全链路${TAG}`;
  cleanup.convQuestions.push(q1);

  const m1 = await addUserModel('openai', `http://host.docker.internal:${MOCK_PORT}/v1`, 'mock-openai');
  check('新增用户模型', m1.body?.code === 0 && m1.body.data?.id > 0, JSON.stringify(m1.body));
  const sel1 = await api(`/api/ai/models/${m1.body.data.id}/select`, { method: 'PUT', token: userA });
  check('选中用户模型', sel1.body?.code === 0);
  const a1 = await ask(q1);
  check('OpenAI 协议真实调用', a1.body?.data?.degraded === false && a1.body.data.answer.includes('MOCK_OPENAI_OK'), JSON.stringify(a1.body).slice(0, 200));

  const m2 = await addUserModel('anthropic', `http://host.docker.internal:${MOCK_PORT}/v1`, 'mock-anthropic');
  const sel2 = await api(`/api/ai/models/${m2.body.data.id}/select`, { method: 'PUT', token: userA });
  const a2 = await ask(q1 + '-anthropic');
  cleanup.convQuestions.push(q1 + '-anthropic');
  check('Anthropic 协议真实调用', sel2.body?.code === 0 && a2.body?.data?.degraded === false && a2.body.data.answer.includes('MOCK_ANTHROPIC_OK'), JSON.stringify(a2.body).slice(0, 200));

  const pm = await api('/api/admin/platform-models', {
    method: 'POST', token: admin,
    body: { name: 'TMP_PLATFORM_' + TAG, protocol: 'openai', baseUrl: `http://host.docker.internal:${MOCK_PORT}/v1`, modelId: 'mock-platform', apiKey: 'sk-mock' },
  });
  check('新增平台模型', pm.body?.code === 0 && pm.body.data?.id > 0, JSON.stringify(pm.body));
  if (pm.body?.data?.id) {
    cleanup.platform.push(pm.body.data.id);
    const selP = await api(`/api/ai/platform-models/${pm.body.data.id}/select`, { method: 'PUT', token: userA });
    const qp = q1 + '-platform';
    cleanup.convQuestions.push(qp);
    const ap = await ask(qp);
    check('平台托管模型调用', selP.body?.code === 0 && ap.body?.data?.degraded === false && ap.body.data.answer.includes('MOCK_OPENAI_OK'), JSON.stringify(ap.body).slice(0, 200));
  }

  const hist = await api('/api/ai/history', { token: userA });
  check('AI 对话留痕', (hist.body?.data || []).some((h) => String(h.question).startsWith(q1)), 'history 未找到测试问题');

  await new Promise((r) => mock.close(r));
  const qd = q1 + '-down';
  cleanup.convQuestions.push(qd);
  const ad = await ask(qd);
  check('LLM 不可用降级', ad.body?.data?.degraded === true && ad.body.data.answer.length > 0, JSON.stringify(ad.body).slice(0, 200));
  mock.listen(MOCK_PORT, '0.0.0.0');

  /* ---------- 4. 限流阈值 ---------- */
  const codes = [];
  for (let i = 1; i <= 6; i++) {
    const r = await api('/api/points-submit', { method: 'POST', token: userB, body: {} });
    codes.push(r.body?.code);
  }
  check('点位提交限流 5 次后 429', codes.slice(0, 5).every((c) => c === 40001) && codes[5] === 42901, JSON.stringify(codes));
  const exp = [];
  for (let i = 1; i <= 4; i++) {
    const r = await api('/api/me/export?scope=journal', { token: userB });
    exp.push(r.body?.code);
  }
  check('导出限流 3 次后 429', exp.slice(0, 3).every((c) => c === 0) && exp[3] === 42901, JSON.stringify(exp));

  /* ---------- 5. 管理写接口业务效果 ---------- */
  const can = await api('/api/admin/canteens', { method: 'POST', token: admin, body: { name: 'TMP_MAP_' + TAG, type: 1 } });
  const canId = can.body?.data?.id;
  check('新增点位', can.body?.code === 0 && canId > 0, JSON.stringify(can.body));
  if (canId) {
    cleanup.canteens.push(canId);
    const pos = await api(`/api/admin/canteens/${canId}/position`, { method: 'PUT', token: admin, body: { lat: 26.0666, lng: 119.1999 } });
    check('坐标校准', pos.body?.code === 0, JSON.stringify(pos.body));
    const list = await api('/api/admin/canteens', { token: admin });
    const row = (list.body?.data || []).find((x) => x.id === canId);
    check('坐标落库', row && Math.abs(row.lat - 26.0666) < 1e-6 && Math.abs(row.lng - 119.1999) < 1e-6, JSON.stringify(row && { lat: row.lat, lng: row.lng }));
    const map = await api('/api/points/map');
    const inMap = (map.body?.data || []).flatMap((g) => g.points).some((p) => p.id === canId);
    check('地图接口包含校准点位', inMap, 'points/map 未出现');
  }

  // 维度（type=3 菜品）
  const dims = await api('/api/admin/dimensions', { token: admin });
  const keys3 = new Set();
  for (const d of dims.body.data) for (const t of d.applicableTypes) if (t === 3) keys3.add(d.key);
  const scores3 = Object.fromEntries([...keys3].map((k) => [k, 4]));
  const dishIds = sql(`SELECT d.id FROM dish d JOIN station s ON s.id=d.station_id JOIN canteen c ON c.id=s.canteen_id WHERE c.type=3 AND d.status=0 AND d.id NOT IN (SELECT subject_id FROM review WHERE user_id=33 AND subject_type=0) ORDER BY d.id LIMIT 6;`)
    .trim().split(/\s+/).map(Number).filter(Boolean);

  // 敏感词 level1：打码放行
  const w1 = '测试词' + TAG;
  const addW1 = await api('/api/admin/words', { method: 'POST', token: admin, body: { word: w1, level: 1 } });
  check('新增敏感词 level1', addW1.body?.code === 0, JSON.stringify(addW1.body));
  const words = await api('/api/admin/words', { token: admin });
  const w1row = (words.body?.data || []).find((w) => w.word === w1);
  if (w1row) cleanup.words.push(w1row.id);
  const r1 = await api('/api/reviews', { method: 'POST', token: userA, body: { subjectType: 0, subjectId: dishIds[0], dimensionScores: scores3, content: `好吃${w1}继续` } });
  check('level1 评价发布', r1.body?.code === 0 && r1.body.data?.status === 0, JSON.stringify(r1.body));
  if (r1.body?.data?.reviewId) {
    cleanup.reviews.push(r1.body.data.reviewId);
    const det = await api(`/api/reviews/${r1.body.data.reviewId}`, { token: userA });
    const content = det.body?.data?.content || '';
    check('level1 内容已打码', content.includes('*') && !content.includes(w1), content);
  }

  // 敏感词 level3：转人工
  const w3 = '严重词' + TAG;
  const addW3 = await api('/api/admin/words', { method: 'POST', token: admin, body: { word: w3, level: 3 } });
  const words2 = await api('/api/admin/words', { token: admin });
  const w3row = (words2.body?.data || []).find((w) => w.word === w3);
  if (w3row) cleanup.words.push(w3row.id);
  const r3 = await api('/api/reviews', { method: 'POST', token: userA, body: { subjectType: 0, subjectId: dishIds[1], dimensionScores: scores3, content: `内容${w3}` } });
  check('level3 转人工', addW3.body?.code === 0 && r3.body?.code === 0 && r3.body.data?.status === 1, JSON.stringify(r3.body));
  if (r3.body?.data?.reviewId) {
    cleanup.reviews.push(r3.body.data.reviewId);
    const pending = await api('/api/admin/audit/pending?page=1', { token: admin });
    check('审核队列出现该评价', (pending.body?.data?.list || []).some((x) => x.id === r3.body.data.reviewId), 'pending 未出现');
    const handle = await api(`/api/admin/audit/${r3.body.data.reviewId}`, { method: 'POST', token: admin, body: { action: 'ban', reason: '自动化测试' } });
    check('审核处置生效', handle.body?.code === 0 && handle.body.data?.status === 3, JSON.stringify(handle.body));
  }

  // 菜品推荐标记
  const dish = await api('/api/admin/dishes', { method: 'POST', token: admin, body: { stationId: 1, name: 'TMP_DISH_' + TAG, price: 8, recommended: true } });
  const dishId = dish.body?.data?.id;
  if (dishId) {
    cleanup.dishes.push(dishId);
    const upd = await api(`/api/admin/dishes/${dishId}`, { method: 'PUT', token: admin, body: { name: 'TMP_DISH_' + TAG, price: 9, recommended: true } });
    const row = sql(`SELECT is_recommended, price, status FROM dish WHERE id=${dishId};`).trim();
    check('菜品推荐与价格落库', upd.body?.code === 0 && row.split('\t')[0] === '1' && Number(row.split('\t')[1]) === 9, row);
    const off = await api(`/api/admin/dishes/${dishId}`, { method: 'PUT', token: admin, body: { name: 'TMP_DISH_' + TAG, price: 9, recommended: false } });
    const row2 = sql(`SELECT is_recommended FROM dish WHERE id=${dishId};`).trim();
    check('取消推荐生效', off.body?.code === 0 && row2 === '0', row2);
  }

  // 档口负责人
  const st = await api('/api/admin/stations', { method: 'POST', token: admin, body: { canteenId: 1, name: 'TMP_ST_' + TAG, category: '测试' } });
  const stId = st.body?.data?.id;
  if (stId) {
    cleanup.stations.push(stId);
    const setMgr = await api(`/api/admin/stations/${stId}/manager`, { method: 'PUT', token: admin, body: { userId: 33 } });
    check('指定负责人', setMgr.body?.code === 0, JSON.stringify(setMgr.body));
    const sum = await api(`/api/manager/stations/${stId}/summary`, { token: userA });
    check('负责人可读概览', sum.body?.code === 0 && sum.body.data?.station?.id === stId, JSON.stringify(sum.body).slice(0, 160));
    const post = await api(`/api/manager/stations/${stId}/posts`, { method: 'POST', token: userA, body: { type: 'promo', content: '测试公告' + TAG } });
    check('负责人可发公告', post.body?.code === 0, JSON.stringify(post.body));
    sql(`DELETE FROM station_post WHERE station_id=${stId};`);
  }

  /* ---------- 6. 推送：真实内容 + 7 天去重 ---------- */
  maxNotifId = Number(sql('SELECT IFNULL(MAX(id),0) FROM notification;').trim());
  // 周报：造一条上周评价
  const wr = await api('/api/reviews', { method: 'POST', token: userA, body: { subjectType: 0, subjectId: dishIds[2], dimensionScores: scores3, content: '周报种子' + TAG } });
  if (wr.body?.data?.reviewId) {
    const rid = wr.body.data.reviewId;
    cleanup.reviews.push(rid);
    sql(`UPDATE review SET created_at = NOW() - INTERVAL 8 DAY WHERE id=${rid};`);
    sql(`DELETE FROM notification WHERE user_id=33 AND type='push' AND ref_type='report';`);
    const run1 = await api('/api/admin/push/run', { method: 'POST', token: admin, body: { kind: 'weekly' } });
    const cnt1 = sql(`SELECT COUNT(*) FROM notification WHERE user_id=33 AND type='push' AND ref_type='report' AND created_at > NOW() - INTERVAL 2 MINUTE;`).trim();
    check('周报触发并写入通知', run1.body?.code === 0 && Number(cnt1) >= 1, `${JSON.stringify(run1.body)} count=${cnt1}`);
    const run2 = await api('/api/admin/push/run', { method: 'POST', token: admin, body: { kind: 'weekly' } });
    const cnt2 = sql(`SELECT COUNT(*) FROM notification WHERE user_id=33 AND type='push' AND ref_type='report' AND created_at > NOW() - INTERVAL 2 MINUTE;`).trim();
    check('周报 7 天去重', run2.body?.data?.weekly?.pushed === 0 && cnt2 === cnt1, `pushed=${run2.body?.data?.weekly?.pushed} count=${cnt2}`);
    sql(`DELETE FROM notification WHERE user_id=33 AND type='push' AND ref_type='report';`);
  }
  // 每日：先清掉测试用户近 7 天 digest，确保首次能推
  sql(`DELETE FROM notification WHERE user_id=33 AND type='push' AND ref_type='digest';`);
  const d1 = await api('/api/admin/push/run', { method: 'POST', token: admin, body: { kind: 'daily' } });
  const dcnt = sql(`SELECT COUNT(*) FROM notification WHERE user_id=33 AND type='push' AND ref_type='digest' AND created_at > NOW() - INTERVAL 2 MINUTE;`).trim();
  check('每日灵感触发并写入通知', d1.body?.code === 0 && Number(dcnt) >= 1, `${JSON.stringify(d1.body)} count=${dcnt}`);
  const d2 = await api('/api/admin/push/run', { method: 'POST', token: admin, body: { kind: 'daily' } });
  const dcnt2 = sql(`SELECT COUNT(*) FROM notification WHERE user_id=33 AND type='push' AND ref_type='digest' AND created_at > NOW() - INTERVAL 2 MINUTE;`).trim();
  check('每日灵感 7 天去重', d2.body?.data?.daily?.pushed === 0 && dcnt2 === dcnt, `pushed=${d2.body?.data?.daily?.pushed} count=${dcnt2}`);
  sql(`DELETE FROM notification WHERE user_id=33 AND type='push' AND ref_type='digest';`);

  /* ---------- 7. AI 清理 ---------- */
  for (const id of cleanup.models) await api(`/api/ai/models/${id}`, { method: 'DELETE', token: userA });
  for (const id of cleanup.platform) await api(`/api/admin/platform-models/${id}`, { method: 'DELETE', token: admin });
  for (const q of cleanup.convQuestions) sql(`DELETE FROM ai_conversation WHERE user_id=33 AND question LIKE '${q.replace(/'/g, "''")}%';`);
} catch (e) {
  console.error('E2E 异常：', e);
  fail++;
} finally {
  /* ---------- 清理 ---------- */
  try {
    for (const id of cleanup.dishes) await api(`/api/admin/dishes/${id}`, { method: 'DELETE', token: admin });
    for (const id of cleanup.stations) await api(`/api/admin/stations/${id}`, { method: 'DELETE', token: admin });
    for (const id of cleanup.canteens) await api(`/api/admin/canteens/${id}`, { method: 'DELETE', token: admin });
    for (const id of cleanup.reviews) await api(`/api/admin/reviews/${id}`, { method: 'DELETE', token: admin });
    const wl = await api('/api/admin/words', { token: admin });
    for (const w of (wl.body?.data || [])) {
      if (w.word.includes(TAG)) await api(`/api/admin/words/${w.id}`, { method: 'DELETE', token: admin });
    }
    for (const q of cleanup.convQuestions) sql(`DELETE FROM ai_conversation WHERE user_id=33 AND question LIKE '${q.replace(/'/g, "''")}%';`);
    sql(`DELETE FROM station_post WHERE station_id IN (${cleanup.stations.join(',') || 0});`);
    sql(`DELETE FROM dish WHERE name LIKE 'TMP_DISH_${TAG}%';`);
    sql(`DELETE FROM station WHERE name LIKE 'TMP_ST_${TAG}%';`);
    sql(`DELETE FROM canteen WHERE name LIKE 'TMP_MAP_${TAG}%';`);
    if (maxNotifId > 0) sql(`DELETE FROM notification WHERE id > ${maxNotifId} AND type='push';`);
    if (startNotifId > 0) sql(`DELETE FROM notification WHERE user_id=33 AND id > ${startNotifId};`);
    if (typeof userBId !== 'undefined' && userBId) {
      sql(`DELETE FROM fzu_account WHERE uid='999000009';`);
      sql(`DELETE FROM user WHERE id=${userBId};`);
    }
    console.log('cleanup done');
  } catch (e) {
    console.error('清理异常（需手工检查）：', e.message);
  }
  try { mock.close(); } catch { /* 已关闭 */ }
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail > 0) process.exit(1);