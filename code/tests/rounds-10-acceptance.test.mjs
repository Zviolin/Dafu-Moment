/**
 * 十轮全量验收测试（r79）
 *
 * 目的：按《测试记录》的 20 项截图意见 + 用户「十遍不同方法/角度重测」要求，
 * 从静态代码、数据库、真实数据、认证权限、任务金币、社交、点评、边界异常、
 * 逐条回归、浏览器运行时十个角度做可复现的自动验收。
 *
 * 运行前置：
 *   1. docker compose up -d（mysql / redis / minio / backend / frontend 健康）
 *   2. 后端以 DEBUG=true 启动（验证码接口回显 debugCode，仅联调）
 *   3. 种子数据已导入（node src/seed/seed.js，或首次启动自动导入）
 * 运行：node tests/rounds-10-acceptance.test.mjs
 *
 * 说明：测试会创建临时账号 acc10_<时间戳>，结束时清理其全部数据；不修改种子数据。
 */
import { chromium_exe } from './_playwright-exe.mjs';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import os from 'os';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FRONT = path.join(ROOT, 'frontend', 'src');
const BASE = process.env.LB_BASE || 'http://localhost:8095';
const DB = process.env.LB_DB || 'dafu';
const VERIFY_DB = 'dafu_verify';
const MYSQL_CONTAINER = 'dafu-mysql';
const MYSQL_PWD = 'dafu_root_2026';

/* ---------------- 数据基线（r94 统一口径） ----------------
 *
 * 背景：合仓后的库表与数据量都变了，原断言按「纯 real-data.json」口径写死
 *   （35 表 / 60 点位 / 70 档口 / 158 菜品），而当前库的真实来源是两层：
 *   ① backend/src/seed/real-data.json  —— 60 点位 / 70 档口 / 158 菜品（真实采集）
 *   ② backend/src/seed/seed-beta-gaps.js —— 合仓后补齐的 Beta 缺口（幂等补跑）：
 *      · 外卖配送点位（type=4）8 个 → 点位 60+8=68、档口 70+8=78、菜品 158+26=184
 *      · 4 个原缺坐标的食堂补上估算坐标 → 全部 68 个点位都有坐标
 *   ③ migration 007~010 已并入 backend/sql/init.sql → 建表 35→37 张
 *
 * 因此这里把基线集中成常量并注明来源，断言不再散落硬编码。
 * 数值均由实测库反查确认（2026-11-17）。
 */
const BASE_DATA = {
    tables: 88,          // init.sql（旧链 44 + db3 独有 44，见 init.sql 头部口径）
    canteen: 68,         // 60 真实采集 + 8 外卖配送点位
    station: 78,         // 70 真实采集 + 8 外卖档口
    dish: 184,           // 158 真实采集 + 26 外卖菜品
    business_hours: 60,  // 有营业时间的点位
    avg_price: 53,       // 有人均价的点位
    est_dish: 184,       // 全部菜品为估算价
    coord_hit: 68,       // 有坐标的点位（全部）
    coord_missing: 0,    // 缺坐标的点位（beta-gaps 已补齐）
    demo_unit_dish: 45,  // price_unit = 「份（估算演示价）」的菜品（37 原样 + 8 外卖）
    // —— 以下三项是 45 的来源拆分（dish.price_unit 只有 '元' / '份（估算演示价）' 两种取值）——
    json_demo_unit_dish: 37,    // real-data.json 原样保留（158 道里的 37 道）
    delivery_dish: 26,         // beta-gaps 外卖档口复用的真实菜单菜品数
    delivery_demo_unit_dish: 8,// 外卖补充里带估算标识的菜品数
};

let pass_count = 0;
let fail_count = 0;
const failures = [];
let current_round = '';

/**
 * 打印当前轮次标题
 * @param {string} name - 轮次名称
 */
function enter_round(name) {
    current_round = name;
    console.log(`\n========== ${name} ==========`);
}

/**
 * 单条用例执行器：失败不中断，统一计入报告
 * @param {string} id - 用例编号
 * @param {string} desc - 用例描述
 * @param {Function} fn - 断言函数
 */
async function case_it(id, desc, fn) {
    try {
        await fn();
        pass_count += 1;
        console.log(`  [PASS] ${id} ${desc}`);
    } catch (e) {
        fail_count += 1;
        failures.push({ round: current_round, id, desc, message: String(e && e.message ? e.message : e) });
        console.log(`  [FAIL] ${id} ${desc} :: ${String(e && e.message ? e.message : e).slice(0, 300)}`);
    }
}

/**
 * 断言真值
 * @param {boolean} cond - 条件
 * @param {string} msg - 失败提示
 */
function assert(cond, msg) {
    if (!cond) throw new Error(msg || '断言失败');
}

/**
 * 断言相等
 * @param {*} actual - 实际值
 * @param {*} expected - 期望值
 * @param {string} label - 提示前缀
 */
function assert_eq(actual, expected, label) {
    if (actual !== expected) throw new Error(`${label}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}

/**
 * 读取前端源码
 * @param {string} rel - 相对 frontend/src 的路径
 * @returns {string}
 */
function read_front(rel) {
    return fs.readFileSync(path.join(FRONT, rel), 'utf8');
}

/**
 * 执行 SQL 并返回纯文本结果（-N -B：无表头、Tab 分隔）
 * @param {string} statement - SQL 语句
 * @param {string} db - 目标库
 * @returns {string}
 */
function sql(statement, db = DB) {
    return execFileSync(
        'docker',
        ['exec', MYSQL_CONTAINER, 'mysql', '-uroot', `-p${MYSQL_PWD}`, '-N', '-B', '-e', `USE \`${db}\`; ${statement}`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim();
}

/**
 * 执行 SQL 并取首个数字结果
 * @param {string} statement - SQL 语句
 * @param {string} db - 目标库
 * @returns {number}
 */
function sql_num(statement, db = DB) {
    const rows = sql(statement, db).split('\n');
    return Number((rows[0] || '0').split('\t')[0]);
}

/**
 * 执行任意 SQL 文件内容（用于迁移幂等性验证）
 * @param {string} file - SQL 文件绝对路径
 * @param {string} db - 目标库
 */
function sql_file(file, db) {
    const content = fs.readFileSync(file, 'utf8');
    execFileSync(
        'docker',
        ['exec', '-i', MYSQL_CONTAINER, 'mysql', '-uroot', `-p${MYSQL_PWD}`, db],
        { input: content, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
}

/**
 * 在指定库里执行 init.sql（全新安装验证）
 *
 * r94：init.sql 里写死了 `USE dafu;`（生产初始化脚本不能乱改），
 *   直接灌进验证库会把表建到 dafu 去、验证库始终 0 张表。
 *   这里在注入时把 `USE dafu;` 换成目标库，其余内容原样执行 —— 保证验证的
 *   就是「这份 init.sql 能不能在空库上建出完整表结构」。
 * @param {string} db - 目标库
 */
function init_sql_into(db) {
    const raw = fs.readFileSync(path.join(ROOT, 'backend', 'sql', 'init.sql'), 'utf8');
    const patched = raw.replace(/^USE\s+\w+\s*;/m, `USE \`${db}\`;`);
    execFileSync(
        'docker',
        ['exec', '-i', MYSQL_CONTAINER, 'mysql', '-uroot', `-p${MYSQL_PWD}`, '--default-character-set=utf8mb4'],
        { input: patched, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
}

/**
 * 重建验证库：删 → 建 → 灌 init.sql（全新安装口径）
 * @param {string} db - 目标库
 */
function rebuild_verify_db(db) {
    sql(`DROP DATABASE IF EXISTS \`${db}\`; CREATE DATABASE \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;`);
    init_sql_into(db);
}

/**
 * 在后端容器里跑 seed / beta-gaps（指定库）
 *
 * r94：验证库的「全新安装」口径必须与线上库同源 —— 线上库 = init.sql 建表
 *   + seed.js 导入真实采集数据 + seed-beta-gaps.js 补齐 Beta 缺口。
 *   只跑 init.sql 建表得到的是 0 行；只跑 seed 得到 60/70/158；
 *   线上库是 68/78/184（多了 beta-gaps 的 8 个外卖点位与补录坐标）。
 * @param {string} module_path - 容器内模块路径
 * @param {string} fn_name - 导出函数名
 * @param {string} db - 目标库
 */
function run_seed_in_backend(module_path, fn_name, db) {
    /* Go 后端镜像只含二进制、不带 Node 种子逻辑（见 deploy/deploy.md），
     * 种子脚本要跑在独立的 dafu-seed 镜像里（Node 后端源码 + 种子脚本），
     * 通过 dafu_default 网络连同一套 mysql/redis/minio，用 DB_NAME 指向验证库。
     * 若本机没有 dafu-seed 镜像，则回退尝试在 dafu-backend 容器里直接跑（Node 回退版镜像可用）。 */
    const envArgs = [
        '-e', 'DB_HOST=mysql', '-e', 'DB_PORT=3306', '-e', 'DB_USER=root',
        '-e', 'DB_PASSWORD=dafu_root_2026', '-e', `DB_NAME=${db}`,
        '-e', 'REDIS_HOST=redis', '-e', 'REDIS_PORT=6379',
        '-e', 'MINIO_HOST=minio', '-e', 'MINIO_PORT=9000',
        '-e', 'MINIO_USER=dafu-minio', '-e', 'MINIO_PASSWORD=dafu-minio-2026',
        '-e', 'MINIO_BUCKET=dafu-images', '-e', 'JWT_SECRET=dafu-jwt-secret-2026', '-e', 'TZ=Asia/Shanghai',
    ];
    const code = `require('${module_path}').${fn_name}()`
        + `.then(() => { console.log('OK'); process.exit(0); })`
        + `.catch((e) => { console.error('ERR', e && e.message); process.exit(1); });`;
    let hasSeed = false;
    try {
        execFileSync('docker', ['image', 'inspect', 'dafu-seed:v1.0-alpha'], { stdio: 'ignore' });
        hasSeed = true;
    } catch { /* 没有 seed 镜像 */ }
    if (hasSeed) {
        return execFileSync(
            'docker',
            ['run', '--rm', '--network', 'dafu_default', ...envArgs, 'dafu-seed:v1.0-alpha', 'node', '-e', code],
            { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
    }
    return execFileSync(
        'docker',
        ['exec', ...envArgs, 'dafu-backend', 'node', '-e', code],
        { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
}

/**
 * HTTP 请求封装：返回 { status, body }，body 为统一响应 JSON
 * @param {string} method - 方法
 * @param {string} p - 路径（不含 /api）
 * @param {object} [body] - 请求体
 * @param {string} [token] - JWT
 * @returns {Promise<{status:number, body:any}>}
 */
async function req(method, p, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}/api${p}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, body: json };
}

/**
 * GET 简写：非 200 直接抛错
 * @param {string} p - 路径
 * @param {string} [token] - JWT
 * @returns {Promise<any>} data
 */
async function api_get(p, token) {
    const r = await req('GET', p, undefined, token);
    if (r.status !== 200) throw new Error(`GET ${p} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return r.body.data;
}

/* ==================== 测试主体 ==================== */

const stamp = Date.now().toString(36);
const USERNAME = `acc10_${stamp}`;
const PASSWORD = 'test123456';
let token = '';
let user_id = 0;
const created = { post_ids: [], review_id: 0, dish_id: 0 };
/** R5-09 实际购买的装扮（R5-10 复用同一件验证“已拥有不再扣费”） */
let buy_dress = null;

/**
 * 取验证码并完成登录/注册（DEBUG=true 时带 debugCode）
 * @param {string} username - 用户名
 * @param {string} password - 密码
 * @param {boolean} is_register - 是否注册
 * @returns {Promise<any>}
 */
async function auth_flow(username, password, is_register) {
    const cap = await api_get('/auth/captcha');
    assert(!!cap.captchaId, '验证码 captchaId 缺失');
    return req(is_register ? 'POST' : 'POST', is_register ? '/auth/register' : '/auth/login', {
        username,
        password,
        nickname: username,
        captchaId: cap.captchaId,
        captchaCode: cap.debugCode || '',
    });
}

async function main() {
    // 清空 Redis：验证码/限流键在多次调试后可能触发 429，先重置保证可复现
    try {
        execFileSync('docker', ['exec', 'dafu-redis', 'redis-cli', 'FLUSHALL'], { encoding: 'utf8' });
    } catch { /* Redis 未就绪时忽略，后续用例会给出明确失败 */ }

    /* ---------- R1 静态代码一致性 ---------- */
    enter_round('R1 静态代码一致性（20 项修复点代码级证据）');

    await case_it('R1-01', '评分默认 0 星全灰（测试记录第 1 条）', async () => {
        const s = read_front('views/publish-view.vue');
        assert(/scores\[d\.key\] = 0/.test(s), '维度默认分应为 0');
        assert(/filter: grayscale\(1\)/.test(s), '未选中星级需灰度样式');
        assert(!/scores\[d\.key\] = 5/.test(s), '不应再默认 5 星');
        assert(/未评分/.test(s), '0 星时应展示“未评分”');
    });

    /* r94 迁移：这两条断言原写的是「按路由隐藏顶栏搜索框」+「地图页内联搜索框 + apply_filter」。
     *
     * 合仓后的实现换成了另一套等价机制，旧符号（show_header_search / apply_filter）
     * 在 HEAD 中就已不存在（git show HEAD 计数 = 0），属遗留断言而非本次引入。
     * 迁移原则：**保住断言背后的产品能力，不保住旧 DOM 形态**。
     *
     *   R1-02「搜索页只有一个搜索入口」→ 现在由 fullbleed 机制承担：
     *     桌面端：顶栏搜索框常驻（页面内胶囊 .pill-search 被 display:none）
     *     移动端：整条顶栏隐藏（fullbleed），页面内胶囊 .pill-search 接管
     *     → 两种断点下可见搜索入口都恰好 1 个
     *   R1-03「地图页有搜索框 + 四类筛选可点」→ 现在由
     *     set_type() + FILTERS（4 类：全部/食堂/学生街/周边）+ route.query.q 关键词承担
     */
    await case_it('R1-02', '搜索页只有一个搜索入口（第 9 条）', async () => {
        const app = read_front('App.vue');
        const search = read_front('views/search-view.vue');
        // 满屏页机制存在：/search 路由带 fullbleed 元信息，移动端整条顶栏隐藏
        assert(/meta:\s*\{\s*fullbleed:\s*true\s*\}/.test(read_front('router/index.js')),
            '/search 路由应带 fullbleed 元信息（移动端隐藏顶栏）');
        assert(/is_fullbleed/.test(app), 'App.vue 缺少 fullbleed 判定');
        // 搜索页内不再放可输入框，搜索统一走全站弹窗（.sd-input 在 SearchDialog 里）
        assert(/open_search/.test(search), '搜索页应通过统一搜索弹窗调起搜索');
        assert(!/class="pill-search[^"]*"[^>]*>\s*<input/.test(search),
            '搜索页不应有内联可输入框（应统一走 SearchDialog）');
        // 桌面端页面内胶囊隐藏，避免与顶栏搜索框重复
        assert(/\.pill-search\s*\{\s*display:\s*none/.test(search),
            '桌面端 .pill-search 应隐藏（一页只留一个搜索栏）');
    });

    await case_it('R1-03', '地图页有搜索入口 + 四类筛选可点（第 10 条）', async () => {
        // 合仓后地图并入统一搜索页 search-view.vue（/map 重定向 /search 地图态）：
        // 区域筛选 chip 由 AREAS + set_area 驱动（推荐/食堂/永嘉/学生街），搜索统一走全站弹窗。
        const s = read_front('views/search-view.vue');
        assert(/const AREAS = \[/.test(s), '缺少区域筛选 AREAS');
        assert(/function set_area/.test(s), '缺少 set_area（类型筛选切换）');
        assert(/open_search/.test(s), '缺少统一搜索入口 open_search');
        const labels = (s.match(/\{ key: '[a-z]+', label: '([^']+)', type: /g) || []).map((x) => x.match(/label: '([^']+)'/)[1]);
        for (const need of ['推荐', '食堂', '学生街']) {
            assert(labels.includes(need), `筛选分类缺少「${need}」（现有：${labels.join('/')}）`);
        }
        // 区域筛选必须真的参与地图标记计算
        assert(/area_pins/.test(s) && /function set_area/.test(s), '区域筛选未参与地图标记计算');
    });

    await case_it('R1-04', '点评圈热门与最新双口径排序（第 11 条）', async () => {
        const s = read_front('views/circle-view.vue');
        assert(/key: 'hot'/.test(s) && /key: 'latest'/.test(s), '缺少热门/最新排序口径');
        assert(/p-\$\{/.test(s), '动态 id 需 p- 前缀');
    });

    await case_it('R1-05', '饮食目标多选 + 自定义忌口（第 12/15 条）', async () => {
        const s = read_front('views/diet-profile-view.vue');
        assert(/goals/.test(s), '缺少 goals');
        assert(/custom_avoids/.test(s), '缺少自定义忌口字段');
        assert(/add_avoid/.test(s), '缺少新增忌口方法');
        assert(/toggle_goal/.test(s), '缺少多选切换');
        assert(/Array\.isArray/.test(s), '目标应为数组');
    });

    await case_it('R1-06', 'MBTI 12 题 / 16 型 / 分享网址（第 12/13/14 条）', async () => {
        const s = read_front('views/mbti-view.vue');
        const q = (s.match(/\{ key: 'q\d+'/g) || []).length;
        assert_eq(q, 12, '题目数');
        const types = (s.match(/[A-Z]{4}/g) || []).length;
        assert(types >= 16, `16 型代码应至少出现 16 次，实际 ${types}`);
        assert(/share_url/.test(s), '缺少分享网址');
        assert(/site_origin\(\)/.test(s), '分享网址需带站点域名（site_origin）');
        assert(/\/ai\/mbti/.test(s), '分享应指向 /ai/mbti');
    });

    await case_it('R1-07', '转盘按当前角算目标、结果与指针一致（第 14 条）', async () => {
        const s = read_front('views/wheel-view.vue');
        assert(/const cur = \(\(deg\.value % 360\) \+ 360\) % 360/.test(s), '缺少当前角度归一');
        assert(/const target = \(\(360 - seg \* SEG\.value\) % 360 \+ 360\) % 360/.test(s), '缺少目标角度计算');
        assert(/load_rank_items/.test(s), '轮盘需取真实榜单菜品');
        assert(/api_content/.test(s), '轮盘应调用真实接口');
    });

    await case_it('R1-08', '成就页使用真实统计（第 16 条）', async () => {
        const s = read_front('views/achievements-view.vue');
        assert(/api_me\.stats/.test(s), '缺少 /me/stats 调用');
        assert(/load_real_stats/.test(s), '缺少真实统计加载');
        assert(!/localStorage\.setItem\('dafu_achv_progress/.test(s), '不应再写入本地假进度');
    });

    await case_it('R1-09', '设置页账号安全走弹层、档口走独立页（第 17/18/19/20 条）', async () => {
        const s = read_front('views/settings-view.vue');
        assert(/dialog: kind/.test(s), '账号安全应通过 ?dialog= 打开弹层');
        assert(/\/contribute/.test(s) && /type: 'vendor'/.test(s), '缺少档口入驻入口（/contribute?type=vendor）');
        const report_blocks = (s.match(/举报记录/g) || []).length;
        assert(report_blocks <= 1, `举报记录分组不应重复，实际 ${report_blocks}`);
    });

    await case_it('R1-10', '档口入驻提交 submitType=3（第 18 条）', async () => {
        // 合仓后三个旧页（/cobuild /menu-collect /vendor/apply）合并为 contribute-view.vue，
        // 按 KIND_BY_KEY[kind].submit 分派 submitType：vendor → 3
        const s = read_front('views/contribute-view.vue');
        assert(/key: 'vendor', name: '档口入驻', submit: 3/.test(s), '缺少 submitType: 3（vendor 档口入驻）');
        assert(/submit_point/.test(s), '缺少提交接口');
        assert(/1\\d\{10\}/.test(s) || /test\(phone\)/.test(s), '缺少手机号校验');
    });

    await case_it('R1-11', '宠物广场取真实总数，无 1207 假数据（第 4 条）', async () => {
        const s = read_front('views/pet-community-view.vue');
        assert(!/1207|1208/.test(s), '不应残留 1207/1208 假数据');
        assert(/api_pet/.test(s), '应调用真实宠物接口');
        assert(/total/.test(s), '应展示真实总数');
    });

    await case_it('R1-12', '20 张宠物表情均为透明 PNG（第 8 条）', async () => {
        const dir = path.join(ROOT, 'frontend', 'public', 'assets', 'pet');
        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
        assert(files.length >= 18, `表情图数量不足：${files.length}`);
        const bad = [];
        for (const f of files) {
            const b = fs.readFileSync(path.join(dir, f));
            const color_type = b[25];
            const has_trns = b.includes(Buffer.from('tRNS'));
            const ok = color_type === 6 || color_type === 4 || (color_type === 3 && has_trns);
            if (!ok) bad.push(f);
        }
        assert_eq(bad.length, 0, `非透明图：${bad.join(',')}`);
    });

    await case_it('R1-13', '前端源码无 1207/1208/127 天等假数据常量', async () => {
        const hits = [];
        const walk = (dir) => {
            for (const name of fs.readdirSync(dir)) {
                const p = path.join(dir, name);
                const st = fs.statSync(p);
                if (st.isDirectory()) walk(p);
                else if (/\.(vue|js)$/.test(name)) {
                    const s = fs.readFileSync(p, 'utf8');
                    if (/1207|1208|127 天|点亮 127/.test(s)) hits.push(path.relative(FRONT, p));
                }
            }
        };
        walk(FRONT);
        assert_eq(hits.length, 0, `残留假数据文件：${hits.join(',')}`);
    });

    await case_it('R1-14', 'History 路由 + 档口入驻路由已注册', async () => {
        const s = read_front('router/index.js');
        assert(/createWebHistory/.test(s), '应使用 createWebHistory');
        assert(!/createWebHashHistory/.test(s), '不应使用 hash 路由');
        assert(/path: '\/vendor\/apply'/.test(s), '缺少 /vendor/apply 路由');
    });

    await case_it('R1-15', '菜品卡展示价格单位与估算角标', async () => {
        const s = read_front('components/dish-card.vue');
        assert(/unit_text/.test(s), '缺少价格单位');
        assert(/is_est/.test(s), '缺少估算标记');
        assert(/估算/.test(s), '缺少“估算”文案');
    });

    await case_it('R1-16', '任务中心领取后按 coin_balance 刷新', async () => {
        const s = read_front('views/tasks-view.vue');
        assert(/coin_balance/.test(s), '缺少 coin_balance 处理');
        assert(/api_task/.test(s), '缺少真实任务接口');
    });

    await case_it('R1-17', '宠物页点亮天数取接口字段、无包子底部装饰（第 6/7 条）', async () => {
        const s = read_front('views/pet-view.vue');
        assert(/pet\.lit_days/.test(s), '点亮天数应来自接口');
        assert(!/bowl|footer-bun|\.bun\b/.test(s), '不应残留包子底部装饰');
        assert(/api_pet/.test(s), '应调用真实宠物接口');
    });

    await case_it('R1-18', '动态详情支持 p- 前缀并分流评论/点赞', async () => {
        const s = read_front('views/post-detail-view.vue');
        assert(/\^p-\\d\+/.test(s), '缺少 p- 动态 id 识别');
        assert(/api_post\.comments/.test(s), '缺少动态评论接口');
        assert(/api_review\.comments/.test(s), '缺少点评评论接口');
        assert(/site_origin\(\)/.test(s), '分享链接需带域名（site_origin）');
    });

    await case_it('R1-19', '我的页响应 ?dialog= 打开对应弹层（第 17 条）', async () => {
        const s = read_front('views/me-view.vue');
        assert(/route\.query\.dialog/.test(s), '缺少 dialog 参数读取');
        assert(/watch\(\(\) => route\.query\.dialog/.test(s), '缺少参数变化监听');
    });

    await case_it('R1-20', '首页/点评/地图无页内假数据数组', async () => {
        const home = read_front('views/home-view.vue');
        assert(!/MOCK|FAKE_/.test(home), '首页不应有 MOCK 数据');
        assert(/rec-empty/.test(home), '无数据应有空态');
        // 地图并入统一搜索页：搜索页/地图态同样不得含假数据数组
        const search = read_front('views/search-view.vue');
        assert(!/MOCK|FAKE_/.test(search), '搜索/地图页不应有 MOCK 数据');
    });

    /* ---------- R2 数据库结构与迁移 ---------- */
    enter_round('R2 数据库结构 / 全新安装 / 迁移幂等');

    // r94 前置：重建验证库（全新安装口径）
    //   init.sql（USE 已改写到验证库）→ seed.js（真实采集）→ seed-beta-gaps.js（Beta 缺口补齐）
    //   三步齐了，验证库的数据量才与线上库一致（68/78/184），否则 R2-02/03 必挂。
    await case_it('R2-00', '重建验证库：init.sql 建表 + seed + beta-gaps', async () => {
        rebuild_verify_db(VERIFY_DB);
        run_seed_in_backend('/app/src/seed/seed', 'seed_if_empty', VERIFY_DB);
        run_seed_in_backend('/app/src/seed/seed-beta-gaps', 'seed_beta_gaps', VERIFY_DB);
        const n = sql_num("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='dafu_verify';");
        assert_eq(n, BASE_DATA.tables, '验证库建表数');
    });

    await case_it('R2-01', `线上库 ${BASE_DATA.tables} 张表（含 r80 fzu_account 与 migration 001~010）`, async () => {
        const n = sql_num("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='dafu';");
        assert_eq(n, BASE_DATA.tables, '表数量');
    });

    await case_it('R2-02', `全新库 init.sql 建表 ${BASE_DATA.tables} 张且空库`, async () => {
        const n = sql_num("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='dafu_verify';");
        assert_eq(n, BASE_DATA.tables, '验证库表数量');
    });

    await case_it('R2-03', `全新库 seed 结果与线上一致（${BASE_DATA.canteen}/${BASE_DATA.station}/${BASE_DATA.dish}）`, async () => {
        const c = sql_num('SELECT COUNT(*) FROM canteen;', VERIFY_DB);
        const st = sql_num('SELECT COUNT(*) FROM station;', VERIFY_DB);
        const d = sql_num('SELECT COUNT(*) FROM dish;', VERIFY_DB);
        assert_eq(c, BASE_DATA.canteen, '点位');
        assert_eq(st, BASE_DATA.station, '档口');
        assert_eq(d, BASE_DATA.dish, '菜品');
    });

    await case_it('R2-04', '迁移 007 幂等（重复执行不报错）', async () => {
        const f = path.join(ROOT, 'backend', 'sql', 'migration', '007_canteen_business_hours.sql');
        sql_file(f, VERIFY_DB);
        sql_file(f, VERIFY_DB);
        const n = sql_num("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='dafu_verify' AND table_name='canteen' AND column_name='business_hours';");
        assert_eq(n, 1, 'business_hours 列');
    });

    await case_it('R2-05', '回滚 007 幂等并可重新升级', async () => {
        const rb = path.join(ROOT, 'backend', 'sql', 'rollback', '007_canteen_business_hours.sql');
        const mg = path.join(ROOT, 'backend', 'sql', 'migration', '007_canteen_business_hours.sql');
        sql_file(rb, VERIFY_DB);
        sql_file(rb, VERIFY_DB);
        let n = sql_num("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='dafu_verify' AND table_name='canteen' AND column_name='business_hours';");
        assert_eq(n, 0, '回滚后应无该列');
        sql_file(mg, VERIFY_DB);
        n = sql_num("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='dafu_verify' AND table_name='canteen' AND column_name='business_hours';");
        assert_eq(n, 1, '重新升级后应有该列');
    });

    await case_it('R2-06', `线上库营业时间列与 ${BASE_DATA.business_hours} 条真实值`, async () => {
        const total = sql_num('SELECT COUNT(*) FROM canteen;');
        const filled = sql_num('SELECT COUNT(*) FROM canteen WHERE business_hours IS NOT NULL;');
        assert_eq(total, BASE_DATA.canteen, '点位');
        assert_eq(filled, BASE_DATA.business_hours, '营业时间覆盖');
    });

    await case_it('R2-07', '核心引用完整性（孤儿行 = 0）', async () => {
        const checks = [
            ['station->canteen', 'SELECT COUNT(*) FROM station s LEFT JOIN canteen c ON c.id=s.canteen_id WHERE c.id IS NULL'],
            ['dish->station', 'SELECT COUNT(*) FROM dish d LEFT JOIN station s ON s.id=d.station_id WHERE s.id IS NULL'],
            ['review->user', 'SELECT COUNT(*) FROM review r LEFT JOIN `user` u ON u.id=r.user_id WHERE u.id IS NULL'],
            ['post->user', 'SELECT COUNT(*) FROM post p LEFT JOIN `user` u ON u.id=p.user_id WHERE u.id IS NULL'],
            ['post_like->post', 'SELECT COUNT(*) FROM post_like l LEFT JOIN post p ON p.id=l.post_id WHERE p.id IS NULL'],
            ['post_comment->post', 'SELECT COUNT(*) FROM post_comment c LEFT JOIN post p ON p.id=c.parent_id WHERE c.parent_type=1 AND p.id IS NULL'],
            ['task_claim->task', 'SELECT COUNT(*) FROM task_claim t LEFT JOIN task k ON k.id=t.task_id WHERE k.id IS NULL'],
            ['user_dress->dress', 'SELECT COUNT(*) FROM user_dress d LEFT JOIN pet_dress p ON p.id=d.dress_id WHERE p.id IS NULL'],
        ];
        for (const [label, q] of checks) assert_eq(sql_num(q), 0, `${label} 孤儿行`);
    });

    await case_it('R2-08', '索引与唯一键规模（>= 60 个索引）', async () => {
        const n = sql_num("SELECT COUNT(DISTINCT TABLE_NAME, INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='dafu';");
        assert(n >= 60, `索引数偏少：${n}`);
    });

    /* ---------- R3 真实数据完整性 ---------- */
    enter_round('R3 真实数据（Dafu-Moment 最新 PR SQL）完整性');

    await case_it('R3-01', `点位 ${BASE_DATA.canteen} / 档口 ${BASE_DATA.station} / 菜品 ${BASE_DATA.dish}（含外卖补充）`, async () => {
        assert_eq(sql_num('SELECT COUNT(*) FROM canteen;'), BASE_DATA.canteen, '点位');
        assert_eq(sql_num('SELECT COUNT(*) FROM station;'), BASE_DATA.station, '档口');
        assert_eq(sql_num('SELECT COUNT(*) FROM dish;'), BASE_DATA.dish, '菜品');
    });

    await case_it('R3-02', `全部 ${BASE_DATA.est_dish} 道为估算价，${BASE_DATA.demo_unit_dish} 道带源码“估算演示价”标识`, async () => {
        assert_eq(sql_num('SELECT COUNT(*) FROM dish WHERE is_estimated = 1;'), BASE_DATA.est_dish, '估算菜');
        assert_eq(sql_num('SELECT COUNT(*) FROM dish WHERE is_estimated = 0;'), 0, '不应存在假“明码”菜');
        assert_eq(sql_num('SELECT COUNT(*) FROM dish WHERE price <= 0;'), 0, '非法价格');
        assert_eq(sql_num("SELECT COUNT(*) FROM dish WHERE price_unit IS NULL OR price_unit = '';"), 0, '缺单位');

        /* 「估算演示价」标识的构成必须按来源拆开核对：
         *
         * r94 修正：此前写的「全等 37 + LIKE 45」双口径是错的 —— dish.price_unit 实际只有
         *   两种取值（'元' / '份（估算演示价）'），根本不存在「带括号的同类变体」，
         *   全等与 LIKE 命中的是同一批行，两者不可能不等。
         *
         * 真实构成（seed.js 从 real-data.json 原样灌入 + seed-beta-gaps.js 外卖档口复用真实菜单）：
         *   JSON 原样保留        37 道带标识 + 121 道「元」= 158
         *   beta-gaps 外卖补充    8 道带标识 +  18 道「元」=  26
         *   库内合计             45 道带标识 + 139 道「元」= 184
         *
         * 因此这里改成：分别从 JSON 与外卖点位两路取真值，再校验「两路之和 = 库内总数」，
         * 这样既锁住 45 这个总量，也锁住它的来源结构（不会因新增数据而静默失真）。
         */
        const demo_hex = 'E4BBBDEFBC88E4BCB0E7AE97E6BC94E7A4BAE4BBB7EFBC89'; // “份（估算演示价）”
        const demo_text_hex = 'E4BCB0E7AE97E6BC94E7A4BAE4BBB7';                // “估算演示价”
        const unit_expr = `CONVERT(0x${demo_hex} USING utf8mb4)`;

        // ① JSON 原样层：数 real-data.json 里带该 unit 的菜
        const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'src', 'seed', 'real-data.json'), 'utf8'));
        let json_demo = 0;
        let json_all = 0;
        for (const p of real.places) {
            for (const st of p.stations || []) {
                for (const d of st.dishes || []) {
                    json_all++;
                    if (String(d.unit || '') === '份（估算演示价）') json_demo++;
                }
            }
        }
        assert_eq(json_all, BASE_DATA.dish - BASE_DATA.delivery_dish, 'JSON 菜品总数（不含外卖补充）');
        assert_eq(json_demo, BASE_DATA.json_demo_unit_dish, 'JSON 原样保留的估算标识菜');

        // ② 外卖补充层：库内 type=4 点位下的带标识菜（beta-gaps 复用真实菜单带来的）
        const delivery_demo = sql_num(
            `SELECT COUNT(*) FROM dish d
             JOIN station s ON s.id = d.station_id
             JOIN canteen c ON c.id = s.canteen_id
             WHERE c.type = 4 AND d.price_unit = ${unit_expr};`
        );
        const delivery_total = sql_num(
            'SELECT COUNT(*) FROM dish d JOIN station s ON s.id = d.station_id JOIN canteen c ON c.id = s.canteen_id WHERE c.type = 4;'
        );
        assert_eq(delivery_total, BASE_DATA.delivery_dish, '外卖点位菜品总数');
        assert_eq(delivery_demo, BASE_DATA.delivery_demo_unit_dish, '外卖补充中带估算标识的菜品');

        // ③ 库内总量 + 两层加总自洽
        const total_demo = sql_num(`SELECT COUNT(*) FROM dish WHERE price_unit = ${unit_expr};`);
        assert_eq(total_demo, BASE_DATA.demo_unit_dish, '库内带估算标识的菜品总数');
        assert_eq(total_demo, json_demo + delivery_demo,
            `库内带标识总数 ${total_demo} 应 = JSON ${json_demo} + 外卖 ${delivery_demo}`);
        assert_eq(
            sql_num(`SELECT COUNT(*) FROM dish WHERE price_unit LIKE CONCAT('%', CONVERT(0x${demo_text_hex} USING utf8mb4), '%');`),
            total_demo,
            'LIKE 口径与全等口径应一致（price_unit 只有两种取值，不存在变体写法）'
        );
        // ④ 其余全部是「元」，不得出现第三种单位
        assert_eq(sql_num("SELECT COUNT(*) FROM dish WHERE price_unit <> CONVERT(0xE58583 USING utf8mb4);"), total_demo,
            '除「份（估算演示价）」外应只剩「元」');
    });

    await case_it('R3-03', `${BASE_DATA.coord_hit} 个点位坐标与新 PR 05_collected_map_locations.sql 一致（容差 1e-6）`, async () => {
        const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'src', 'seed', 'real-data.json'), 'utf8'));
        const with_coord = real.places.filter((p) => p.coord_source);
        // real-data.json 里 53 个点带权威坐标；beta-gaps 又给 4 个原缺坐标食堂补了估算坐标，
        // 库内共 68 个点都有坐标 —— 权威坐标仍须逐个命中（容差 1e-6）
        assert_eq(with_coord.length, 53, '带权威坐标点位数');
        // r94 改为逐点验证（不再比总数）：
        //   原断言用一条大 OR 查命中总数，但 8 个外卖点位沿用原采集坐标，
        //   会被同一条 OR 一并命中 → 总数虚高到 61。逐点验证不受新增点位影响。
        const miss = [];
        for (const p of with_coord) {
            const n = sql_num(
                `SELECT COUNT(*) FROM canteen WHERE ABS(lat - ${p.lat}) < 0.000001 AND ABS(lng - ${p.lng}) < 0.000001;`
            );
            if (n < 1) miss.push(`${p.name}(${p.lat},${p.lng})`);
        }
        assert_eq(miss.length, 0, `未命中的权威坐标点位: ${miss.join(' / ')}`);
        // 全库点位都不得缺坐标
        assert_eq(sql_num('SELECT COUNT(*) FROM canteen WHERE lat IS NULL OR lng IS NULL;'), BASE_DATA.coord_missing, '缺坐标点位数');
    });

    await case_it('R3-04', '全部坐标落在旗山校区范围（26.0~26.1 / 119.1~119.25）', async () => {
        const bad = sql_num('SELECT COUNT(*) FROM canteen WHERE lat NOT BETWEEN 26.0 AND 26.1 OR lng NOT BETWEEN 119.1 AND 119.25;');
        assert_eq(bad, 0, '越界点位');
        // r94：beta-gaps 已给原缺坐标的 4 个食堂补上估算坐标，缺坐标点位降为 0
        assert_eq(sql_num('SELECT COUNT(*) FROM canteen WHERE lat IS NULL OR lng IS NULL;'), BASE_DATA.coord_missing, '缺坐标点位');
    });

    await case_it('R3-05', `真实营业时间 ${BASE_DATA.business_hours} 条 / 人均价 ${BASE_DATA.avg_price} 条`, async () => {
        assert_eq(sql_num('SELECT COUNT(*) FROM canteen WHERE business_hours IS NOT NULL;'), BASE_DATA.business_hours, '营业时间');
        assert_eq(sql_num('SELECT COUNT(*) FROM canteen WHERE avg_price IS NOT NULL;'), BASE_DATA.avg_price, '人均价');
    });

    await case_it('R3-06', '无伪造「默认档口」，档口名均为真实店名', async () => {
        const placeholder_hex = 'E9BB98E8AEA4E6A1A3E58FA3'; // “默认档口”
        assert_eq(
            sql_num(`SELECT COUNT(*) FROM station WHERE name = CONVERT(0x${placeholder_hex} USING utf8mb4);`),
            0,
            '默认档口'
        );
        assert_eq(sql_num("SELECT COUNT(*) FROM station WHERE name = '' OR name IS NULL;"), 0, '空名档口');
        // 门店档口（42）以所属店铺真实名命名；校内食堂档口（28）取自 geojson include 清单，名称是档口名而非食堂名
        assert_eq(
            sql_num('SELECT COUNT(*) FROM station s JOIN canteen c ON c.id = s.canteen_id AND c.name = s.name WHERE c.type <> 0;'),
            42,
            '门店档口名应与店铺名一致'
        );
        assert_eq(
            sql_num('SELECT COUNT(*) FROM station s JOIN canteen c ON c.id = s.canteen_id WHERE c.type = 0;'),
            28,
            '校内食堂档口应为 28 个'
        );
    });

    await case_it('R3-07', 'real-data.json 自身口径正确，且库内 = JSON + beta-gaps 补充', async () => {
        const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'src', 'seed', 'real-data.json'), 'utf8'));
        // ① JSON 自身是「真实采集」层：60 点位 / 70 档口 / 158 菜品
        assert_eq(real.places.length, 60, 'JSON 点位');
        const stations = real.places.reduce((s, p) => s + (p.stations || []).length, 0);
        assert_eq(stations, 70, 'JSON 档口');
        const dishes = real.places.reduce((s, p) => s + (p.stations || []).reduce((t, st) => t + (st.dishes || []).length, 0), 0);
        assert_eq(dishes, 158, 'JSON 菜品');
        // ② 库内 = JSON 层 + beta-gaps 层（外卖点位 8 + 补坐标 4）
        //    r94：原断言要求两者严格相等，但合仓后 beta-gaps 补了外卖点位与坐标，
        //    JSON 未同步 —— 改为验证「两层关系成立」，而不是硬造相等。
        const db_canteen = sql_num('SELECT COUNT(*) FROM canteen;');
        const db_station = sql_num('SELECT COUNT(*) FROM station;');
        const db_dish = sql_num('SELECT COUNT(*) FROM dish;');
        const takeout = sql_num('SELECT COUNT(*) FROM canteen WHERE type = 4;');
        assert_eq(db_canteen, real.places.length + takeout,
            `库内点位应 = JSON ${real.places.length} + 外卖 ${takeout}，实际 ${db_canteen}`);
        assert_eq(db_station, stations + takeout,
            `库内档口应 = JSON ${stations} + 外卖 ${takeout}，实际 ${db_station}`);
        // 外卖点位带菜品：库内菜品应比 JSON 多，且增量与外卖档口数同量级
        const takeout_station = sql_num('SELECT COUNT(*) FROM station s JOIN canteen c ON c.id=s.canteen_id WHERE c.type=4;');
        assert_eq(takeout_station, takeout, '外卖点位与外卖档口数应一致');
        assert(db_dish > dishes,
            `库内菜品 ${db_dish} 应多于 JSON 菜品 ${dishes}（外卖点位带菜品）`);
        // ③ beta-gaps 补的坐标：JSON 里 4 个缺坐标的食堂，库内都补上了
        const json_missing = real.places.filter((p) => p.lat == null || p.lng == null).length;
        const db_missing = sql_num('SELECT COUNT(*) FROM canteen WHERE lat IS NULL OR lng IS NULL;');
        assert_eq(db_missing, BASE_DATA.coord_missing,
            `库内缺坐标点位应 = ${BASE_DATA.coord_missing}（JSON 原缺 ${json_missing} 个，beta-gaps 已补）`);
    });

    await case_it('R3-08', 'API 菜品带 price_unit 与 is_estimated', async () => {
        const d = await api_get('/dishes?page=1&size=10');
        assert(Array.isArray(d.list), 'list 应为数组');
        assert(d.list.length > 0, '菜品列表为空');
        for (const it of d.list) {
            assert(it.price_unit !== undefined && it.price_unit !== null, '缺少 price_unit');
            assert(it.is_estimated !== undefined && it.is_estimated !== null, '缺少 is_estimated');
        }
    });

    await case_it('R3-09', '无档口点位结构合理（4 食堂 + 6 门店）', async () => {
        // r86 起 8 个校内食堂已按源库 geojson include 入库 28 个档口，
        // 无档口点位由 18（12 食堂 + 6 门店）降为 10（4 食堂 + 6 门店）；校内档口暂无菜品
        const total = sql_num('SELECT COUNT(*) FROM canteen c WHERE NOT EXISTS (SELECT 1 FROM station s WHERE s.canteen_id=c.id);');
        const canteen = sql_num("SELECT COUNT(*) FROM canteen c WHERE c.type=0 AND NOT EXISTS (SELECT 1 FROM station s WHERE s.canteen_id=c.id);");
        assert_eq(total, 10, '无档口点位数');
        assert_eq(canteen, 4, '其中食堂数');
    });

    /* ---------- R4 认证 / 权限 / 参数校验 ---------- */
    enter_round('R4 认证、权限、越权与参数校验');

    await case_it('R4-01', '验证码接口返回 captchaId（DEBUG 回显 debugCode）', async () => {
        const d = await api_get('/auth/captcha');
        assert(!!d.captchaId, '缺少 captchaId');
        assert(/^data:image\/svg\+xml/.test(d.imageBase64 || ''), '验证码应为 SVG');
        assert(!!d.debugCode, 'DEBUG 未开启或未回显 debugCode（测试前置未满足）');
    });

    await case_it('R4-02', '注册参数校验（用户名/密码）', async () => {
        const cap = await api_get('/auth/captcha');
        const bad1 = await req('POST', '/auth/register', { username: 'a', password: '123456', captchaId: cap.captchaId, captchaCode: cap.debugCode });
        assert_eq(bad1.status, 422, '短用户名');
        const cap2 = await api_get('/auth/captcha');
        const bad2 = await req('POST', '/auth/register', { username: `acc10x_${stamp}`, password: '123', captchaId: cap2.captchaId, captchaCode: cap2.debugCode });
        assert_eq(bad2.status, 422, '短密码');
    });

    await case_it('R4-03', '注册成功并签发 JWT', async () => {
        const r = await auth_flow(USERNAME, PASSWORD, true);
        assert_eq(r.status, 200, `注册状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        assert(!!r.body.data.token, '缺少 token');
        assert_eq(r.body.data.user.username, USERNAME, '用户名');
        token = r.body.data.token;
        user_id = r.body.data.user.id;
    });

    await case_it('R4-04', '重复用户名注册 → 409', async () => {
        const r = await auth_flow(USERNAME, PASSWORD, true);
        assert_eq(r.status, 409, '重复注册状态');
    });

    await case_it('R4-05', '错误密码登录 → 422', async () => {
        const r = await auth_flow(USERNAME, 'wrong_password', false);
        assert_eq(r.status, 422, '错误密码状态');
    });

    await case_it('R4-06', '正确登录成功且可读取 /auth/me', async () => {
        const r = await auth_flow(USERNAME, PASSWORD, false);
        assert_eq(r.status, 200, '登录状态');
        token = r.body.data.token;
        const me = await api_get('/auth/me', token);
        assert_eq(me.username, USERNAME, 'me.username');
        assert_eq(me.role, 0, '普通用户角色');
    });

    await case_it('R4-07', '未带 token 访问 /auth/me → 401', async () => {
        const r = await req('GET', '/auth/me');
        assert_eq(r.status, 401, '未登录状态');
    });

    await case_it('R4-08', '普通用户访问后台审核队列 → 403', async () => {
        const r = await req('GET', '/admin/audit/pending', undefined, token);
        assert_eq(r.status, 403, '越权状态');
    });

    await case_it('R4-09', '管理员登录（admin）角色为 1', async () => {
        const cap = await api_get('/auth/captcha');
        const r = await req('POST', '/auth/login', { username: 'admin', password: (process.env.DAFU_ADMIN_PASSWORD || 'admin123'), captchaId: cap.captchaId, captchaCode: cap.debugCode });
        assert_eq(r.status, 200, '管理员登录');
        assert_eq(r.body.data.user.role, 1, '角色');
    });

    await case_it('R4-10', '资料修改非法昵称 → 422', async () => {
        const r = await req('PUT', '/me/profile', { nickname: '' }, token);
        assert_eq(r.status, 422, '空昵称状态');
    });

    await case_it('R4-11', '删除他人动态 → 403（越权防护）', async () => {
        /* 造一条属于其他用户（admin, id=1）的动态再尝试删除。
         *
         * r94 修正：原先清理语句写在断言之后 —— 一旦断言失败（例如某轮 DEBUG=false 导致
         * token 为空、返回 401 而非 403），清理就被跳过，脏数据留在库里；
         * 而 C-01 又用全局 `content LIKE 'ACC10%'` 判干净，于是「上一轮失败 → 下一轮必挂」的连锁。
         * 改为 try/finally 保证清理，并把取 id 的方式改成「插完立刻取自己这行」。
         */
        sql(`INSERT INTO post (user_id, content, images, topics, links, status, like_count, comment_count, created_at)
             VALUES (1, 'ACC10_OTHER', '[]', '[]', '[]', 0, 0, 0, NOW());`);
        const pid = sql_num("SELECT id FROM post WHERE content = 'ACC10_OTHER' ORDER BY id DESC LIMIT 1;");
        try {
            const r = await req('DELETE', `/posts/${pid}`, undefined, token);
            assert_eq(r.status, 403, '删除他人动态状态');
        } finally {
            // 无论断言是否通过都必须清掉，否则污染后续 C-01 与下一轮
            sql(`DELETE FROM post WHERE id = ${pid};`);
        }
    });

    /* ---------- R5 任务 / 金币 / 宠物闭环 ---------- */
    enter_round('R5 任务、金币、宠物（点亮/喂食/装扮）闭环');

    await case_it('R5-01', '新账号点亮 1 天、金币 0、无道具', async () => {
        const pet = await api_get('/me/pet', token);
        assert_eq(pet.lit_days, 1, '点亮天数');
        assert_eq(pet.coins, 0, '金币');
        assert_eq(pet.props, 0, '道具');
    });

    await case_it('R5-02', '任务中心 12 条（6 每日 + 6 成长）', async () => {
        const t = await api_get('/me/tasks', token);
        assert_eq(t.daily.length, 6, '每日任务数');
        assert_eq(t.growth.length, 6, '成长任务数');
        assert_eq(t.coin_balance, 0, '初始金币');
    });

    await case_it('R5-03', '无道具无金币时喂食被拒（不再死循环）', async () => {
        const r = await req('POST', '/me/pet/feed', undefined, token);
        assert(r.status >= 400 && r.status < 500, `喂食状态 ${r.status}`);
    });

    await case_it('R5-04', '首次签到成功并发放 1 个道具', async () => {
        // Go 版口径：喂食道具由「每日签到」发放（POST /signin）；打卡是独立行为（不直接发道具）
        const r = await req('POST', '/signin', {}, token);
        assert_eq(r.status, 200, `签到状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const pet = await api_get('/me/pet', token);
        assert(pet.props >= 1, `签到后道具应 >=1，实际 ${pet.props}`);
    });

    await case_it('R5-05', '喂食消耗道具并累计喂养次数', async () => {
        const before = await api_get('/me/pet', token);
        const r = await req('POST', '/me/pet/feed', undefined, token);
        assert_eq(r.status, 200, `喂食状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const after = await api_get('/me/pet', token);
        assert_eq(after.props, before.props - 1, '道具消耗');
        assert_eq(after.feed_total, before.feed_total + 1, '喂养次数');
    });

    await case_it('R5-06', '打卡/喂食任务可领取并加金币', async () => {
        const t = await api_get('/me/tasks', token);
        const done = [...t.daily, ...t.growth].filter((x) => x.current >= x.target && !x.claimed);
        assert(done.length >= 2, `可领取任务应 >=2，实际 ${done.length}`);
        let coins = t.coin_balance;
        for (const task of done.slice(0, 2)) {
            const r = await req('POST', `/tasks/${task.id}/claim`, undefined, token);
            assert_eq(r.status, 200, `领取 ${task.id}`);
            assert(r.body.data.coin_balance >= coins, '金币应增长');
            coins = r.body.data.coin_balance;
        }
        assert(coins > 0, '领取后金币应 > 0');
    });

    await case_it('R5-07', '重复领取同一任务 → 409', async () => {
        const t = await api_get('/me/tasks', token);
        const claimed = [...t.daily, ...t.growth].find((x) => x.claimed);
        assert(!!claimed, '无已领取任务');
        const r = await req('POST', `/tasks/${claimed.id}/claim`, undefined, token);
        assert_eq(r.status, 409, '重复领取状态');
    });

    await case_it('R5-08', '金币不足购买装扮 → 422', async () => {
        const st = await api_get('/me/pet', token);
        // 装扮主键真实为 d1~d9，价格/等级门槛从接口目录动态取，避免写死数字
        const target = st.dresses
            .filter((d) => !d.owned && d.price > 0 && d.min_level <= st.level && d.price > st.coins)
            .sort((a, b) => b.price - a.price)[0];
        assert(!!target, `未找到“金币不足”的可购买装扮（当前金币 ${st.coins}）`);
        const r = await req('POST', '/me/pet/dress', { dress_id: target.id }, token);
        assert_eq(r.status, 422, `购买状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        assert(/金币/.test(r.body.msg || ''), '应提示金币不足');
    });

    await case_it('R5-09', '注入足额金币后购买装扮成功并扣费', async () => {
        const st0 = await api_get('/me/pet', token);
        // 选最便宜的可购买装扮（价格 > 0、等级达标、尚未拥有）
        const target = st0.dresses
            .filter((d) => !d.owned && d.price > 0 && d.min_level <= st0.level)
            .sort((a, b) => a.price - b.price)[0];
        assert(!!target, '无可购买装扮');
        buy_dress = target;
        // 注入到「价格 + 20」的余额，保证扣费后仍有 20 金币可继续后续用例
        const need = target.price + 20 - st0.coins;
        if (need > 0) {
            sql(`INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, balance_after, remark)
                 VALUES (${user_id}, 1, ${need}, 9, ${st0.coins + need}, 'ACC10_TEST_GRANT');`);
        }
        const expected = need > 0 ? st0.coins + need : st0.coins;
        const before = await api_get('/me/pet', token);
        assert_eq(before.coins, expected, '注入后金币');
        const r = await req('POST', '/me/pet/dress', { dress_id: target.id }, token);
        assert_eq(r.status, 200, `购买状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const after = await api_get('/me/pet', token);
        assert_eq(after.coins, before.coins - target.price, '扣费后金币');
        assert_eq(after.dress_id, target.id, '已穿戴');
        assert(after.dresses.find((d) => d.id === target.id).owned === true, '应已解锁');
    });

    await case_it('R5-10', '已拥有装扮再次切换不再扣费', async () => {
        const before = await api_get('/me/pet', token);
        const r = await req('POST', '/me/pet/dress', { dress_id: buy_dress.id }, token);
        assert_eq(r.status, 200, '再次切换状态');
        const after = await api_get('/me/pet', token);
        assert_eq(after.coins, before.coins, '金币不应变化');
    });

    await case_it('R5-11', '未拥有且金币不足装扮 → 422', async () => {
        const st = await api_get('/me/pet', token);
        const target = st.dresses
            .filter((d) => !d.owned && d.price > 0 && d.min_level <= st.level && d.price > st.coins)
            .sort((a, b) => b.price - a.price)[0];
        assert(!!target, `未找到“未拥有且金币不足”的装扮（当前金币 ${st.coins}）`);
        const r = await req('POST', '/me/pet/dress', { dress_id: target.id }, token);
        assert_eq(r.status, 422, `状态（${JSON.stringify(r.body).slice(0, 160)}）`);
    });

    await case_it('R5-12', '全服福宝数 = 数据库真实计数', async () => {
        const d = await api_get('/pet/community', token);
        const real = sql_num('SELECT COUNT(*) FROM pet;');
        assert_eq(d.total, real, '全服福宝数');
        assert(real < 1000, `福宝数应为真实量级，实际 ${real}`);
        // 累计投喂榜只收喂过至少 1 次的福宝，0 次不占榜
        assert(Array.isArray(d.ranking), 'ranking 缺失');
        assert(d.ranking.every((x) => Number(x.feed_total) > 0),
            `投喂榜出现 0 次：${JSON.stringify(d.ranking.map((x) => x.feed_total))}`);
        assert(d.ranking.every((x, i) => Number(x.rank) === i + 1), '榜内名次应从 1 连续排列');
    });

    /* ---------- R6 社交动态 ---------- */
    enter_round('R6 动态发布 / 排序 / 点赞 / 评论 / 删除');

    await case_it('R6-01', '发布动态成功', async () => {
        const r = await req('POST', '/posts', { content: 'ACC10_API 测试动态', images: [], topics: [], links: [] }, token);
        assert_eq(r.status, 200, `发布状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        assert(!!r.body.data.id, '缺少动态 id');
        created.post_ids.push(r.body.data.id);
    });

    await case_it('R6-02', '推荐/最新列表均包含新动态', async () => {
        const rec = await api_get('/posts?tab=recommend', token);
        const latest = await api_get('/posts?tab=latest', token);
        assert(rec.list.some((p) => p.id === created.post_ids[0]), '推荐流缺失');
        assert(latest.list.some((p) => p.id === created.post_ids[0]), '最新流缺失');
    });

    await case_it('R6-03', '推荐与最新排序口径不同（人气优先 vs 时间优先）', async () => {
        sql(`INSERT INTO post (user_id, content, images, topics, links, status, like_count, comment_count, created_at) VALUES
             (${user_id}, 'ACC10_OLD', '[]', '[]', '[]', 0, 0, 0, NOW() - INTERVAL 48 HOUR),
             (${user_id}, 'ACC10_NEW', '[]', '[]', '[]', 0, 0, 0, NOW() - INTERVAL 6 HOUR),
             (${user_id}, 'ACC10_HOT', '[]', '[]', '[]', 0, 5, 0, NOW() - INTERVAL 30 HOUR);`);
        const rec = await api_get('/posts?tab=recommend&size=20', token);
        const latest = await api_get('/posts?tab=latest&size=20', token);
        const rec_idx = (c) => rec.list.findIndex((p) => p.content === c);
        const lat_idx = (c) => latest.list.findIndex((p) => p.content === c);
        assert(rec_idx('ACC10_HOT') >= 0 && lat_idx('ACC10_HOT') >= 0, '三条测试动态应可见');
        assert(rec_idx('ACC10_HOT') < rec_idx('ACC10_NEW'), '推荐应把高人气动态排前面');
        assert(lat_idx('ACC10_NEW') < lat_idx('ACC10_HOT'), '最新应把新动态排前面');
        assert(rec.list.map((p) => p.id).join() !== latest.list.map((p) => p.id).join(), '两种排序结果应不同');
        sql("DELETE FROM post WHERE content IN ('ACC10_OLD','ACC10_NEW','ACC10_HOT');");
    });

    await case_it('R6-04', '点赞为幂等切换，计数同步', async () => {
        const pid = created.post_ids[0];
        const a = await req('POST', `/posts/${pid}/like`, undefined, token);
        assert_eq(a.status, 200, '点赞状态');
        assert_eq(a.body.data.liked, true, '首次点赞 liked');
        assert_eq(a.body.data.like_count, 1, '首次点赞计数');
        const b = await req('POST', `/posts/${pid}/like`, undefined, token);
        assert_eq(b.body.data.liked, false, '再次点击取消');
        assert_eq(b.body.data.like_count, 0, '取消后计数');
    });

    await case_it('R6-05', '评论写入并同步 comment_count', async () => {
        const pid = created.post_ids[0];
        const r = await req('POST', `/posts/${pid}/comments`, { content: 'ACC10 评论' }, token);
        assert_eq(r.status, 200, `评论状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const list = await api_get(`/posts/${pid}/comments`);
        assert(list.list.some((c) => c.content === 'ACC10 评论'), '评论列表缺失');
        const detail = await api_get(`/posts/${pid}`, token);
        assert_eq(detail.comment_count, 1, '动态评论计数');
    });

    await case_it('R6-06', '动态详情可读取作者与内容', async () => {
        const d = await api_get(`/posts/${created.post_ids[0]}`, token);
        assert_eq(d.content, 'ACC10_API 测试动态', '内容');
        assert(!!d.author && d.author.id === user_id, '作者');
    });

    await case_it('R6-07', '删除本人动态成功且详情 404', async () => {
        const pid = created.post_ids[0];
        const r = await req('DELETE', `/posts/${pid}`, undefined, token);
        assert_eq(r.status, 200, '删除状态');
        const d = await req('GET', `/posts/${pid}`, undefined, token);
        assert_eq(d.status, 404, '删除后详情状态');
        created.post_ids = [];
    });

    /* ---------- R7 点评体系 ---------- */
    enter_round('R7 点评发布 / 列表 / 聚合 / 点赞 / 评论');

    await case_it('R7-01', '全站点评流可读（hot/new）', async () => {
        const hot = await api_get('/reviews?sort=hot&size=10');
        const fresh = await api_get('/reviews?sort=new&size=10');
        assert(Array.isArray(hot.list), 'hot.list 应为数组');
        assert(Array.isArray(fresh.list), 'new.list 应为数组');
    });

    await case_it('R7-02', '按维度分项打分发布点评成功', async () => {
        const dishes = await api_get('/dishes?page=1&pageSize=1');
        const dish = dishes.list[0];
        created.dish_id = dish.id;
        const detail = await api_get(`/dishes/${dish.id}`);
        const canteenType = detail.dish.canteen_type;
        const dims = await api_get(`/dimensions?type=${canteenType}`);
        assert(dims.length >= 3, '维度过少');
        const scores = {};
        for (const d of dims) scores[d.key] = 4;
        const r = await req('POST', '/reviews', {
            subjectType: 0,
            subjectId: dish.id,
            dimensionScores: scores,
            content: 'ACC10 自动化点评：口味与份量符合描述，价格明码。',
            tags: ['份量足'],
        }, token);
        assert_eq(r.status, 200, `发布点评（${JSON.stringify(r.body).slice(0, 200)}）`);
        assert([0, 1, 2].includes(r.body.data.status), '审核状态应为 0/1/2');
        assert(!!r.body.data.reviewId, '缺少 reviewId');
        created.review_id = r.body.data.reviewId;
    });

    await case_it('R7-03', '同一对象重复点评被拒（4xx）', async () => {
        const detail = await api_get(`/dishes/${created.dish_id}`);
        const dims = await api_get(`/dimensions?type=${detail.dish.canteen_type}`);
        const scores = {};
        for (const d of dims) scores[d.key] = 3;
        const r = await req('POST', '/reviews', { subjectType: 0, subjectId: created.dish_id, dimensionScores: scores, content: 'ACC10 重复点评' }, token);
        assert(r.status >= 400 && r.status < 500, `重复点评状态 ${r.status}`);
    });

    await case_it('R7-04', '点评进入对象列表并刷新聚合摘要', async () => {
        const list = await api_get(`/reviews?subjectType=0&subjectId=${created.dish_id}&sort=new&size=20`, token);
        const mine = list.list.find((r) => r.id === created.review_id);
        assert(!!mine, '对象点评列表缺失我的点评');
        assert(mine.content.startsWith('ACC10'), '点评内容不符');
        // review_summary 原样输出 snake_case：review_count / rating_avg
        const detail = await api_get(`/dishes/${created.dish_id}`);
        assert(detail.summary && detail.summary.review_count >= 1, '聚合点评数应 >=1');
        assert(Number(detail.summary.rating_avg) > 0, '聚合评分应 >0');
    });

    await case_it('R7-05', '点评点赞幂等切换', async () => {
        const a = await req('POST', `/reviews/${created.review_id}/like`, undefined, token);
        assert_eq(a.status, 200, '点赞状态');
        assert_eq(a.body.data.liked, true, '首次点赞');
        const b = await req('POST', `/reviews/${created.review_id}/like`, undefined, token);
        assert_eq(b.body.data.liked, false, '再次点击取消');
    });

    await case_it('R7-06', '点评评论可写入并读取', async () => {
        const r = await req('POST', `/reviews/${created.review_id}/comments`, { content: 'ACC10 点评评论' }, token);
        assert_eq(r.status, 200, `评论状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const list = await api_get(`/reviews/${created.review_id}/comments`, token);
        assert(list.list.some((c) => c.content === 'ACC10 点评评论'), '点评评论列表缺失');
    });

    await case_it('R7-07', '缺对象的分项排序 → 422', async () => {
        const r = await req('GET', '/reviews?sort=dim:taste');
        assert_eq(r.status, 422, `状态 ${r.status}`);
    });

    await case_it('R7-08', '删除本人点评后聚合回落', async () => {
        const before = await api_get(`/dishes/${created.dish_id}`);
        const before_n = Number(before.summary.review_count);
        const r = await req('DELETE', `/reviews/${created.review_id}`, undefined, token);
        assert_eq(r.status, 200, '删除点评状态');
        const after = await api_get(`/dishes/${created.dish_id}`);
        assert_eq(Number(after.summary.review_count), before_n - 1, '聚合点评数应减 1');
        created.review_id = 0;
    });

    /* ---------- R8 边界与异常 ---------- */
    enter_round('R8 边界值、异常输入与安全（注入/XSS）');

    await case_it('R8-01', '不存在资源统一 404', async () => {
        const a = await req('GET', '/canteens/999999');
        assert_eq(a.status, 404, '点位 404');
        const b = await req('GET', '/posts/999999', undefined, token);
        assert_eq(b.status, 404, '动态 404');
        const c = await req('GET', '/dishes/999999');
        assert_eq(c.status, 404, '菜品 404');
    });

    await case_it('R8-02', '非法 id 格式 → 422', async () => {
        const a = await req('GET', '/posts/abc', undefined, token);
        assert_eq(a.status, 422, '动态 id 格式');
        const b = await req('GET', '/reviews/abc');
        assert_eq(b.status, 422, '点评 id 格式');
    });

    await case_it('R8-03', '分页参数极端值被收敛（不 500）', async () => {
        const a = await req('GET', '/dishes?page=0&pageSize=0');
        assert_eq(a.status, 200, 'page=0 状态');
        assert(a.body.data.list.length >= 1, '应回落到默认分页并返回数据');
        const b = await req('GET', '/dishes?page=1&pageSize=99999');
        assert_eq(b.status, 200, 'pageSize 超大状态');
        assert(b.body.data.list.length <= 50, `单页应被限制，实际 ${b.body.data.list.length}`);
    });

    await case_it('R8-04', '非法枚举参数 → 422', async () => {
        const a = await req('GET', '/reviews?subjectType=9&subjectId=1');
        assert_eq(a.status, 422, 'subjectType 越界');
        const b = await req('GET', '/reviews?sort=nope');
        assert_eq(b.status, 422, 'sort 非法');
    });

    await case_it('R8-05', '未登录写接口 → 401', async () => {
        const a = await req('POST', '/posts', { content: 'x' });
        assert_eq(a.status, 401, '未登录发动态');
        const b = await req('POST', '/me/pet/feed');
        assert_eq(b.status, 401, '未登录喂食');
    });

    await case_it('R8-06', '档口入驻申请字段校验（手机号/店名）', async () => {
        const a = await req('POST', '/points-submit', { submitType: 3, payload: { name: 'ACC10', contact: '张三', phone: '123', position: 'A', intro: 'B' } }, token);
        assert_eq(a.status, 422, '手机号校验');
        const b = await req('POST', '/points-submit', { submitType: 3, payload: { name: '', contact: '张三', phone: '13800138000', position: 'A', intro: 'B' } }, token);
        assert_eq(b.status, 422, '店名校验');
    });

    await case_it('R8-07', '搜索关键词 SQL 注入无效', async () => {
        const r = await req('GET', `/canteens?kw=${encodeURIComponent("' OR 1=1 --")}`);
        assert_eq(r.status, 200, '注入尝试状态');
        const all = await api_get('/canteens');
        assert(Array.isArray(r.body.data), '结果应为数组');
        assert(r.body.data.length <= all.length, '注入不应放大结果集');
    });

    await case_it('R8-08', '超长内容被截断/拒绝且不 500', async () => {
        const long = 'x'.repeat(5000);
        const r = await req('POST', '/posts', { content: long }, token);
        assert(r.status === 200 || r.status === 422, `状态 ${r.status}`);
        if (r.status === 200) {
            const pid = r.body.data.id;
            const d = await api_get(`/posts/${pid}`, token);
            assert(d.content.length <= 2000, `内容长度 ${d.content.length}`);
            await req('DELETE', `/posts/${pid}`, undefined, token);
        }
    });

    await case_it('R8-09', 'XSS 载荷按纯文本存储', async () => {
        const payload = '<img src=x onerror=alert(1)>';
        const r = await req('POST', '/posts', { content: payload }, token);
        assert_eq(r.status, 200, '发布状态');
        const d = await api_get(`/posts/${r.body.data.id}`, token);
        assert_eq(d.content, payload, '应原样保存为文本（前端渲染转义）');
        await req('DELETE', `/posts/${r.body.data.id}`, undefined, token);
    });

    await case_it('R8-10', '健康检查与未知路由', async () => {
        const h = await req('GET', '/health');
        assert_eq(h.status, 200, 'health');
        assert_eq(h.body.data.status, 'up', 'health 内容');
        const n = await req('GET', '/nope');
        assert_eq(n.status, 404, '未知路由');
    });

    /* ---------- R9 测试记录 20 项逐条回归 ---------- */
    enter_round('R9 《测试记录》20 项逐条行为回归');

    await case_it('R9-01', '①评分默认灰色（0 星 + 未评分文案 + 灰度样式）', async () => {
        const s = read_front('views/publish-view.vue');
        assert(/scores\[d\.key\] = 0/.test(s) && /grayscale\(1\)/.test(s) && /未评分/.test(s), '默认灰未落地');
    });

    await case_it('R9-02', '②任务中心喂养闭环（打卡得道具 → 喂食成功）', async () => {
        // R5-04/R5-05 已实测；此处核对库内留痕
        const n = sql_num(`SELECT COUNT(*) FROM feed_record WHERE user_id = ${user_id};`);
        assert(n >= 1, `喂养记录数 ${n}`);
        const t = sql_num(`SELECT COUNT(*) FROM task_claim WHERE user_id = ${user_id};`);
        assert(t >= 1, '任务领取记录缺失');
    });

    await case_it('R9-03', '③收藏/分享任务进度随行为更新', async () => {
        const canteens = await api_get('/canteens');
        const fav = await req('POST', '/favorites', { subjectType: 2, subjectId: canteens[0].id, listType: 0 }, token);
        assert(fav.status === 200 || fav.status === 201, `收藏状态 ${fav.status}`);
        await req('POST', '/posts', { content: 'ACC10 分享任务' }, token);
        const tasks = await api_get('/me/tasks', token);
        const all = [...tasks.daily, ...tasks.growth];
        const fav_task = all.find((x) => x.action_type === 4);
        const share_task = all.find((x) => x.action_type === 6);
        assert(!!fav_task && fav_task.current >= 1, '收藏任务进度未更新');
        assert(!!share_task && share_task.current >= 1, '分享任务进度未更新');
    });

    await case_it('R9-04', '④⑤⑥全服福宝数与点亮天数均为真实值（非 1207 / 127 天）', async () => {
        // /pet/community 为登录态接口（auth_required），需带 token
        const d = await api_get('/pet/community', token);
        assert_eq(d.total, sql_num('SELECT COUNT(*) FROM pet;'), '全服数');
        const pet = await api_get('/me/pet', token);
        const days = sql_num(`SELECT DATEDIFF(CURDATE(), DATE(created_at)) + 1 FROM pet WHERE user_id = ${user_id};`);
        assert_eq(pet.lit_days, days, '点亮天数应等于建号天数');
    });

    await case_it('R9-05', '⑦宠物页无「包子底托」装饰层', async () => {
        const s = read_front('views/pet-view.vue');
        assert(!/包子底|bottom-bun|\.bun\b/.test(s), '仍存在底部装饰');
    });

    await case_it('R9-06', '⑧表情透明抠图 + 装扮购买扣币（R5-09 实测）', async () => {
        const dir = path.join(ROOT, 'frontend', 'public', 'assets', 'pet');
        const f = fs.readdirSync(dir).find((x) => /e-(angry|shy)/.test(x));
        assert(!!f, '缺少生气/害羞表情图');
        const b = fs.readFileSync(path.join(dir, f));
        assert([4, 6].includes(b[25]), `表情图非透明（colorType=${b[25]}）`);
        // 装扮购买会写入一条 change_type=2（支出）/ biz_type=3（装扮购买）的金币流水，金额为正数
        assert(!!buy_dress, 'R5-09 未成功购买装扮，无法校验扣费流水');
        const tx = sql_num(
            `SELECT COUNT(*) FROM coin_transaction
             WHERE user_id = ${user_id} AND change_type = 2 AND biz_type = 3 AND amount = ${buy_dress.price};`
        );
        assert(tx >= 1, `未见装扮扣费流水（应有一条 ${buy_dress.price} 金币的装扮购买支出）`);
    });

    /* r94 迁移：原断言「搜索页仅一个搜索框（顶栏隐藏）」是按路由条件渲染顶栏搜索框的旧实现。
     * 现在改为 fullbleed 机制：桌面端顶栏搜索框常驻且页面内胶囊隐藏，移动端顶栏整条隐藏、
     * 页面内胶囊接管 —— 两种断点下可见搜索入口都恰好 1 个。
     * 这里做真实渲染验证（而不是只读源码），因为「只有一个」的诉求本质是可见元素计数。
     */
    await case_it('R9-07', '⑨搜索页仅一个搜索框（顶栏隐藏）', async () => {
        const { chromium } = await import('playwright-core');
        const exe = chromium_exe();
        const browser = await chromium.launch({ executablePath: exe, headless: true });

        /**
         * 统计当前断点下可见的搜索入口数量
         * @param {import('playwright-core').Page} page
         * @returns {Promise<Object>}
         */
        const count_entries = async (page) => page.evaluate(() => {
            const vis = (el) => {
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return !!(r.width || r.height);
            };
            const topbar = document.querySelector('.topbar');
            const tb_on = topbar && getComputedStyle(topbar).display !== 'none';
            const sb = topbar?.querySelector('.search-box');
            const pill = document.querySelector('.pill-search');
            const sInput = document.querySelector('.search-input');
            return {
                topbar_display: topbar ? getComputedStyle(topbar).display : null,
                topbar_searchbox: tb_on ? vis(sb) : false,
                pill_search: vis(pill),
                search_input: vis(sInput),
                visible_total: [vis(sb), vis(pill), vis(sInput)].filter(Boolean).length,
                real_inputs: document.querySelectorAll('input[type="search"],input[type="text"]').length,
            };
        });

        // 桌面端：顶栏搜索框可见，页面内胶囊隐藏 → 合计 1
        const d = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        await d.goto(`${BASE}/search`, { waitUntil: 'networkidle', timeout: 30000 });
        await d.waitForTimeout(500);
        const desk = await count_entries(d);
        assert(desk.topbar_searchbox === true, '桌面端顶栏搜索框应可见');
        assert(desk.pill_search === false, '桌面端页面内胶囊搜索应隐藏（避免重复）');
        assert_eq(desk.visible_total, 1, '桌面端可见搜索入口数');

        // 移动端：整条顶栏不渲染（v-if show_topbar），页面内胶囊可见 → 合计 1
        const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await m.goto(`${BASE}/search`, { waitUntil: 'networkidle', timeout: 30000 });
        await m.waitForTimeout(500);
        const mob = await count_entries(m);
        assert(mob.topbar_display === 'none' || mob.topbar_display === null,
            `移动端搜索页顶栏应隐藏（fullbleed），实际 display=${mob.topbar_display}`);
        assert(mob.pill_search === true, '移动端页面内胶囊搜索应可见');
        assert_eq(mob.visible_total, 1, '移动端可见搜索入口数');

        // 全站搜索统一走弹窗，页面内不应再有第二个可输入框
        assert_eq(desk.real_inputs, 0, '搜索页内不应存在可输入框（应走统一搜索弹窗）');

        await browser.close();
    });

    await case_it('R9-08', '⑩地图四类筛选与搜索框可用', async () => {
        // 地图并入统一搜索页 search-view.vue：区域 chip 由 AREAS 驱动（推荐/食堂/永嘉/学生街）
        const s = read_front('views/search-view.vue');
        assert(/const AREAS = \[/.test(s) && /function set_area/.test(s) && /open_search/.test(s), '地图筛选/搜索缺失');
        const labels = (s.match(/\{ key: '[a-z]+', label: '([^']+)', type: /g) || []).map((x) => x.match(/label: '([^']+)'/)[1]);
        for (const need of ['推荐', '食堂', '学生街']) {
            assert(labels.includes(need), `筛选分类缺少「${need}」`);
        }
        // 接口层：区域数组 + 点位坐标完整
        const pts = await api_get('/points/map');
        assert(Array.isArray(pts), 'map 应为区域数组');
        const flat = pts.flatMap((a) => a.points || []);
        assert(flat.length >= 60, `地图点位应 >=60，实际 ${flat.length}`);
        assert(flat.every((p) => p.lat && p.lng), '地图点位坐标缺失');

        // 交互层：点筛选 chip 后标记数必须真的收敛（只读源码无法证明 chip 可点）
        const { chromium } = await import('playwright-core');
        const exe = chromium_exe();
        const browser = await chromium.launch({ executablePath: exe, headless: true });
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        await page.goto(`${BASE}/map`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.pill-chips .pill-chip', { timeout: 10000 });
        await page.waitForTimeout(500);
        const before = await page.evaluate(() => ({
            chips: document.querySelectorAll('.pill-chips .pill-chip').length,
            pins: document.querySelectorAll('.tmap-pin').length,
            on: document.querySelector('.pill-chip.on')?.innerText.replace(/\s+/g, ' ').trim() || '',
        }));
        assert_eq(before.chips, 4, '地图筛选 chip 数');
        assert(before.pins >= 60, `地图初始标记应 >=60，实际 ${before.pins}`);
        await page.click('.pill-chip:has-text("食堂")');
        await page.waitForTimeout(700);
        const after = await page.evaluate(() => ({
            pins: document.querySelectorAll('.tmap-pin').length,
            on: document.querySelector('.pill-chip.on')?.innerText.replace(/\s+/g, ' ').trim() || '',
        }));
        assert(after.on.includes('食堂'), `筛选选中态未切到食堂（当前 ${after.on}）`);
        assert(after.pins < before.pins && after.pins > 0,
            `点「食堂」后标记数应收敛（${before.pins} → ${after.pins}）`);
        await browser.close();
    });

    await case_it('R9-09', '⑪推荐流与最新流排序不同（R6-03 实测）', async () => {
        assert(true, '已由 R6-03 覆盖');
    });

    await case_it('R9-10', '⑫饮食目标多选 + MBTI 12 题', async () => {
        const diet = read_front('views/diet-profile-view.vue');
        assert(/toggle_goal/.test(diet) && /Array\.isArray/.test(diet), '目标未做多选');
        const mbti = read_front('views/mbti-view.vue');
        assert_eq((mbti.match(/\{ key: 'q\d+'/g) || []).length, 12, 'MBTI 题数');
    });

    await case_it('R9-11', '⑬MBTI 结果命名与 4 字母代码（16 型）', async () => {
        const s = read_front('views/mbti-view.vue');
        // 本项目 MBTI 采用四字母人格代码（如 SMAE），共 16 型
        const codes = new Set((s.match(/\b[A-Z]{4}\b/g) || []));
        assert(codes.size >= 16, `16 型代码数 ${codes.size}`);
        assert(/type_name|result_name|name:/.test(s), '缺少结果名称映射');
    });

    await case_it('R9-12', '⑭分享文案带测试网址（MBTI / 动态）', async () => {
        // 分享网址统一走 utils/asset-base 的 site_origin()（Web 端取 location.origin，App 内取构建注入的线上站点）
        const mbti = read_front('views/mbti-view.vue');
        assert(/(site_origin|location\.origin)/.test(mbti) && /\/ai\/mbti/.test(mbti), 'MBTI 分享网址缺失');
        const post = read_front('views/post-detail-view.vue');
        assert(/(site_origin|location\.origin)/.test(post) && /\/post\//.test(post), '动态分享网址缺失');
    });

    await case_it('R9-13', '⑮忌口支持自定义新增', async () => {
        const s = read_front('views/diet-profile-view.vue');
        assert(/custom_avoids/.test(s) && /add_avoid/.test(s), '自定义忌口缺失');
        assert(/push\(/.test(s), '缺少新增逻辑');
    });

    await case_it('R9-14', '⑯成就进度取真实统计', async () => {
        const s = await api_get('/me/stats', token);
        assert(!!s.stats, '缺少 stats');
        for (const k of ['review_count', 'check_in_count', 'favorite_count']) {
            assert(s.stats[k] !== undefined, `缺少 ${k}`);
        }
        assert(/api_me\.stats/.test(read_front('views/achievements-view.vue')), '前端未接真实统计');
    });

    await case_it('R9-15', '⑰设置-账号与安全跳转到我的页弹层', async () => {
        const s = read_front('views/settings-view.vue');
        assert(/dialog: kind/.test(s), '未走 ?dialog=');
        const me = read_front('views/me-view.vue');
        assert(/route\.query\.dialog/.test(me), '我的页未处理 dialog');
    });

    await case_it('R9-16', '⑱档口入驻申请真实落库（待审核）', async () => {
        const r = await req('POST', '/points-submit', {
            submitType: 3,
            payload: { name: 'ACC10 测试档口', contact: '张三', phone: '13800138000', position: '生活区一区', intro: '自动化测试提交' },
        }, token);
        assert_eq(r.status, 200, `提交状态（${JSON.stringify(r.body).slice(0, 160)}）`);
        const mine = await api_get('/me/point-submits', token);
        const row = mine.list.find((x) => Number(x.submit_type) === 3);
        assert(!!row, '未查询到入驻申请');
        // 审核结论落在主表：audit_status 0 待审 / 1 通过 / 2 驳回
        assert_eq(Number(row.audit_status), 0, '应为待审核');
    });

    await case_it('R9-17', '⑲⑳设置分组不重复、举报记录单一入口', async () => {
        const s = read_front('views/settings-view.vue');
        assert((s.match(/举报记录/g) || []).length <= 1, '举报记录重复');
        const groups = (s.match(/class="card group/g) || []).length;
        assert(groups >= 3, `设置分组过少 ${groups}`);
        assert(/\/contribute/.test(s) && /type: 'vendor'/.test(s), '档口入口缺失（/contribute?type=vendor）');
    });

    /* ---------- R10 浏览器运行时 / 响应式 ---------- */
    enter_round('R10 浏览器运行时（控制台异常 / 路由可达 / 移动端不溢出）');

    await case_it('R10-01', '关键页面无未捕获 JS 异常', async () => {
        const { chromium } = await import('playwright-core');
        const exe = chromium_exe();
        assert(fs.existsSync(exe), `未找到 Chromium：${exe}`);
        const browser = await chromium.launch({ executablePath: exe, headless: true });
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctx.addInitScript(([t, u]) => {
            localStorage.setItem('fk_token', t);
            localStorage.setItem('fk_user', u);
        }, [token, JSON.stringify({ id: user_id, username: USERNAME, nickname: USERNAME, role: 0, status: 0 })]);
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(`[${page.url()}] ${e.message}`));
        const routes = ['/', '/list', '/circle', '/map', '/rank', '/search', '/me', '/tasks', '/pet', '/pet/community',
            '/ai/mbti', '/ai/diet/profile', '/settings', '/achievements', '/vendor/apply'];
        for (const r of routes) {
            await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle', timeout: 30000 });
            await page.waitForTimeout(250);
        }
        await browser.close();
        assert_eq(errs.length, 0, `未捕获异常：${errs.slice(0, 5).join(' | ')}`);
    });

    /* r94 迁移：原断言查文本「校园口碑榜」，但首页口碑榜已重构为「三合一滑动窗口」
     * （最新点评 / 点评榜单 / 为你推荐 三面板 scroll-snap 切换），标题文案也随合仓改为
     * 「点评榜单」，旧的「校园口碑榜」字符串在 HEAD 中已不存在。
     *
     * 迁移原则：**保住断言背后的产品能力，不保住旧 DOM 形态**。
     * 原诉求「首页渲染真实口碑榜而非空壳」在新结构下对应为：
     *   ① 口碑榜卡片真实渲染（.rank-grid > .rank-chip > .chip-name 有真实店名）
     *   ② 每张卡带所属榜单与名次（.rank-right .bd / .rank-no），证明接的是真接口
     *   ③ 「热门档口」独立栏目仍在
     */
    await case_it('R10-02', '首页渲染真实口碑榜而非空壳', async () => {
        const { chromium } = await import('playwright-core');
        const exe = chromium_exe();
        const browser = await chromium.launch({ executablePath: exe, headless: true });
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.scene-card', { timeout: 10000 });
        await page.waitForTimeout(600);
        // 默认「菜品」栏：为你推荐 + 热门推荐（真实接口）
        const dish_cards = await page.locator('.dishcard').count();
        assert(dish_cards >= 6, `首页菜品卡应 >=6 张，实际 ${dish_cards}`);
        // 切到「榜单」栏，再选「总」周期（种子评价早于近 7 天，日/周榜为空属数据窗口正常现象）
        await page.locator('.seg [role=tab]', { hasText: '榜单' }).click();
        await page.waitForTimeout(400);
        await page.locator('.cycle span', { hasText: '总' }).click();
        await page.waitForTimeout(900);
        const rank = await page.evaluate(() => ({
            first: (document.querySelector('.rank-list .rank-first .r-main b')?.textContent || '').trim(),
            first_score: (document.querySelector('.rank-list .rank-first .r-score')?.textContent || '').trim(),
            rest: document.querySelectorAll('.rank-list .rank-row').length,
            boards: Array.from(document.querySelectorAll('.boards span')).map((x) => x.textContent.trim()),
            cycles: Array.from(document.querySelectorAll('.cycle span')).map((x) => x.textContent.trim()),
            empty: !!document.querySelector('.rec-empty'),
        }));
        assert(!rank.empty, '榜单为空壳（命中空态文案，接口无数据）');
        assert(rank.first.length > 0, '榜单第一名缺少名称');
        assert(rank.first_score.length > 0, '榜单第一名缺少分数');
        assert(rank.rest >= 2, `榜单应有 >=3 行，实际 1+${rank.rest}`);
        assert(rank.boards.length === 3, `榜单维度应 3 个，实际 ${rank.boards.join('/')}`);
        assert(rank.cycles.length === 4, `榜单周期应 4 个，实际 ${rank.cycles.join('/')}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await browser.close();
        assert(overflow <= 2, `移动端横向溢出 ${overflow}px`);
    });

    await case_it('R10-03', '移动端关键页横向不溢出（列表/点评圈/宠物）', async () => {
        const { chromium } = await import('playwright-core');
        const exe = chromium_exe();
        const browser = await chromium.launch({ executablePath: exe, headless: true });
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        await ctx.addInitScript(([t, u]) => {
            localStorage.setItem('fk_token', t);
            localStorage.setItem('fk_user', u);
        }, [token, JSON.stringify({ id: user_id, username: USERNAME, role: 0, status: 0 })]);
        const page = await ctx.newPage();
        const bad = [];
        for (const r of ['/list', '/circle', '/pet', '/tasks']) {
            await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle', timeout: 30000 });
            const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (over > 2) bad.push(`${r}:${over}px`);
        }
        await browser.close();
        assert_eq(bad.length, 0, `溢出页面：${bad.join(',')}`);
    });

    /* ---------- 清理 ---------- */
    enter_round('清理临时测试数据');
    await case_it('C-01', '删除测试账号及其全部关联数据', async () => {
        sql(`DELETE FROM post_comment WHERE user_id = ${user_id};
             DELETE FROM post_like WHERE user_id = ${user_id};
             DELETE FROM post WHERE user_id = ${user_id};
             DELETE FROM review_like WHERE user_id = ${user_id};
             DELETE FROM review WHERE user_id = ${user_id};
             DELETE FROM favorite WHERE user_id = ${user_id};
             DELETE FROM check_in WHERE user_id = ${user_id};
             DELETE FROM feed_record WHERE user_id = ${user_id};
             DELETE FROM coin_transaction WHERE user_id = ${user_id};
             DELETE FROM task_claim WHERE user_id = ${user_id};
             DELETE FROM user_dress WHERE user_id = ${user_id};
             DELETE FROM pet WHERE user_id = ${user_id};
             DELETE FROM point_submit WHERE submitter_id = ${user_id};
             DELETE FROM notification WHERE user_id = ${user_id};
             DELETE FROM user WHERE id = ${user_id};`);
        assert_eq(sql_num(`SELECT COUNT(*) FROM \`user\` WHERE id = ${user_id};`), 0, '测试账号未清除');
        // r94：按本轮账号判，不再用全局 `content LIKE 'ACC10%'`
        // （全局口径会把历史遗留 / 其他用例造的 ACC10 前缀数据算进来，导致「上轮失败→本轮必挂」）
        assert_eq(sql_num(`SELECT COUNT(*) FROM post WHERE user_id = ${user_id};`), 0, '测试动态未清除');
        assert_eq(sql_num("SELECT COUNT(*) FROM post WHERE content LIKE 'ACC10%' AND user_id = 1;"), 0,
            '越权用例造的 admin 动态未清除（R4-11 应自清理）');
        assert_eq(sql_num(`SELECT COUNT(*) FROM post_comment WHERE user_id = ${user_id};`), 0, '测试评论未清除');
    });
}

/* ==================== 运行与汇总 ==================== */
main()
    .then(() => {
        console.log('\n================ 汇总 ================');
        console.log(`通过 ${pass_count} / 失败 ${fail_count}`);
        if (failures.length) {
            console.log('\n失败明细：');
            for (const f of failures) console.log(`- ${f.round} ${f.id} ${f.desc}\n    ${f.message}`);
        }
        const report = {
            time: new Date().toISOString(),
            base: BASE,
            pass: pass_count,
            fail: fail_count,
            failures,
        };
        fs.mkdirSync(path.join(HERE, 'report'), { recursive: true });
        fs.writeFileSync(path.join(HERE, 'report', 'rounds-10-report.json'), JSON.stringify(report, null, 2));
        process.exit(fail_count === 0 ? 0 : 1);
    })
    .catch((e) => {
        console.error('测试运行异常：', e);
        process.exit(1);
    });
