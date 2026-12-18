/**
 * 统一测试套件工具（_test-kit.mjs）
 *
 * 新增的自动化测试（unit/api-negative/concurrency/ui-smoke）共用这一套「登记用例 → 落盘结果」：
 *   - 每条用例登记 { id, desc, group, priority, ok, msg, ms }
 *   - 结束时写 report/results/<key>.json，由 report.mjs 汇总成 report.html / report.json / SUMMARY.md
 *   - 断言必须带业务含义（状态码 + code + 关键字段），禁止只断言 status==200
 *
 * 约定：
 *   - 用例编号：<模块>-<类型>-<序号>，如 AUTH-NEG-001
 *   - 测试只造自己的数据（随机后缀账号），结束清理；不改种子数据
 *   - 不硬编码真实账号密码；演示账号密码可用环境变量覆盖（DAFU_ADMIN_PASSWORD 等）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPORT_DIR = path.join(HERE, 'report');
export const RESULTS_DIR = path.join(REPORT_DIR, 'results');

/**
 * 清理 Redis 里的限流计数键（仅本地测试环境用）
 *
 * 背景：register 5 次/时、review 10 次/时、login 10 次/10 分 等限流按 IP/用户固定窗口计数，
 * 负向用例（反复提交非法参数）会快速耗尽配额，导致后续「正常用例」被 429 误伤。
 * 与 rounds-10-acceptance 开头的 FLUSHALL 同思路，但只删指定 action 的 rl:* 键，不碰验证码等其他数据。
 * @param {string[]} [actions] 动作名列表（如 ['register','review']）；不传则清理全部 rl:* 键
 * @returns {number} 删除的键数
 */
export function reset_rate_limit(actions) {
    try {
        const list = execFileSync('docker', ['exec', 'dafu-redis', 'redis-cli', '--scan', '--pattern', 'rl:*'], { encoding: 'utf8' })
            .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const picked = actions && actions.length
            ? list.filter((k) => actions.some((a) => k.startsWith(`rl:${a}:`)))
            : list;
        let n = 0;
        for (const k of picked) {
            execFileSync('docker', ['exec', 'dafu-redis', 'redis-cli', 'del', k], { stdio: 'ignore' });
            n++;
        }
        return n;
    } catch {
        return 0; // Redis 不可达时忽略（服务不可用会由用例本身报错）
    }
}

/**
 * 创建一个测试套件
 * @param {{key:string, title:string, layer:string, base?:string}} meta
 */
export function create_suite(meta) {
    const cases = [];
    const started = Date.now();

    /**
     * 登记并执行一条用例
     * @param {string} id 用例编号
     * @param {string} desc 用例描述
     * @param {() => Promise<void>|void} fn 断言体（抛错即失败）
     * @param {{group?:string, priority?:'P0'|'P1'|'P2'}} [opts]
     */
    async function case_it(id, desc, fn, opts = {}) {
        const t0 = Date.now();
        try {
            await fn();
            cases.push({ id, desc, group: opts.group || '', priority: opts.priority || 'P1', ok: true, ms: Date.now() - t0 });
            console.log(`  [PASS] ${id} ${desc}`);
        } catch (e) {
            const msg = String(e && e.message ? e.message : e).slice(0, 400);
            cases.push({ id, desc, group: opts.group || '', priority: opts.priority || 'P1', ok: false, msg, ms: Date.now() - t0 });
            console.log(`  [FAIL] ${id} ${desc} -> ${msg}`);
        }
    }

    /** 落盘结果并返回摘要 */
    function write(extra = {}) {
        fs.mkdirSync(RESULTS_DIR, { recursive: true });
        const pass = cases.filter((c) => c.ok).length;
        const fail = cases.length - pass;
        const out = {
            key: meta.key,
            title: meta.title,
            layer: meta.layer,
            base: meta.base || '',
            started_at: new Date(started).toISOString(),
            duration_ms: Date.now() - started,
            pass,
            fail,
            skip: 0,
            cases,
            ...extra,
        };
        fs.writeFileSync(path.join(RESULTS_DIR, `${meta.key}.json`), JSON.stringify(out, null, 2), 'utf8');
        console.log(`\n[${meta.key}] ${meta.title}: ${pass} passed, ${fail} failed, 共 ${cases.length} 例`);
        return out;
    }

    return { key: meta.key, title: meta.title, layer: meta.layer, base: meta.base || '', case_it, write, cases };
}

/** 断言 */
export function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assert failed');
}

/** 断言相等 */
export function assert_eq(actual, expected, label) {
    if (actual !== expected) {
        throw new Error(`${label}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
    }
}

/**
 * HTTP 请求封装（统一信封 {code,msg,data}）
 * @param {string} base 站点根，如 http://localhost:8095
 */
export function create_api(base) {
    /**
     * @param {string} method
     * @param {string} p 以 /api 开头
     * @param {object} [body]
     * @param {string} [token]
     * @returns {Promise<{status:number, code:number, msg:string, data:any, json:any}>}
     */
    async function req(method, p, body, token) {
        const headers = {};
        if (body !== undefined) headers['content-type'] = 'application/json';
        if (token) headers.authorization = `Bearer ${token}`;
        const r = await fetch(`${base}${p}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await r.text();
        let j = {};
        try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 200) }; }
        return { status: r.status, code: j.code, msg: j.msg, data: j.data, json: j };
    }

    /** 取验证码（DEBUG=true 时含 debugCode） */
    async function captcha() {
        const r = await req('GET', '/api/auth/captcha');
        assert(r.status === 200 && r.code === 0 && r.data && r.data.captchaId, `验证码接口异常: HTTP ${r.status} code=${r.code}`);
        return r.data;
    }

    /** 用演示账号登录（验证码明文依赖 DEBUG=true，仅测试环境） */
    async function login(username, password) {
        const c = await captcha();
        const r = await req('POST', '/api/auth/login', { username, password, captchaId: c.captchaId, captchaCode: c.debugCode });
        assert(r.status === 200 && r.code === 0 && r.data && r.data.token, `登录失败 ${username}: HTTP ${r.status} ${r.msg || ''}`);
        return r.data;
    }

    /** 注册随机测试账号 */
    async function register(username, password = 'it123456', nickname = '自动化测试') {
        const c = await captcha();
        const r = await req('POST', '/api/auth/register', { username, password, nickname, captchaId: c.captchaId, captchaCode: c.debugCode });
        assert(r.status === 200 && r.code === 0 && r.data && r.data.token, `注册失败: HTTP ${r.status} ${r.msg || ''}`);
        return r.data;
    }

    /** 断言某请求以指定 HTTP 状态 + 业务码失败（统一信封口径） */
    function expect_fail(r, want_status, want_code, label = '') {
        const p = label ? `${label}: ` : '';
        assert(r.status === want_status, `${p}期望 HTTP ${want_status}，实际 ${r.status}（code=${r.code} msg=${r.msg || ''}）`);
        if (want_code !== undefined) {
            assert(r.code === want_code, `${p}期望业务码 ${want_code}，实际 ${r.code}（msg=${r.msg || ''}）`);
        }
        assert(r.data === undefined, `${p}错误信封不应携带 data，实际 ${JSON.stringify(r.data)}`);
    }

    return { req, captcha, login, register, expect_fail };
}
