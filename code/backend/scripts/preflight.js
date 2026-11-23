/**
 * 启动自检 —— 跑一遍就知道环境能不能起来
 *
 *   cd code/backend && node scripts/preflight.js
 *
 * 不依赖任何 npm 包，只用 Node 内置模块（net / fs / http）。
 * 检查顺序与真实启动一致：环境变量 → 端口占用 → MySQL → Redis → MinIO → API 健康。
 * 每一步都会打印明确结论，失败时告诉你该怎么修。
 */

const net = require('net');
const fs = require('fs');
const path = require('path');

const C = {
    reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m',
    yellow: '\x1b[33m', dim: '\x1b[90m', bold: '\x1b[1m',
};
const pass = (m) => console.log(`${C.green}  ✓${C.reset} ${m}`);
const fail = (m) => console.log(`${C.red}  ✗${C.reset} ${m}`);
const warn = (m) => console.log(`${C.yellow}  !${C.reset} ${m}`);
const info = (m) => console.log(`${C.dim}      ${m}${C.reset}`);
const head = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

let failures = 0;
let warnings = 0;

function ok(m) { pass(m); }
function bad(m, hint) {
    fail(m);
    if (hint) info(`修复：${hint}`);
    failures++;
}
function soft(m, hint) {
    warn(m);
    if (hint) info(`建议：${hint}`);
    warnings++;
}

/** 检测 TCP 端口是否可连 */
function probe_tcp(host, port, timeout = 2000) {
    return new Promise((resolve) => {
        const sock = new net.Socket();
        const done = (result) => {
            sock.destroy();
            resolve(result);
        };
        sock.setTimeout(timeout);
        sock.once('connect', () => done(true));
        sock.once('timeout', () => done(false));
        sock.once('error', () => done(false));
        sock.connect(port, host);
    });
}

/** 读 .env（如果存在），不覆盖已有的 process.env */
function load_env() {
    const p = path.resolve(__dirname, '../.env');
    if (!fs.existsSync(p)) return null;
    const text = fs.readFileSync(p, 'utf8');
    for (const line of text.split('\n')) {
        const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!m) continue;
        const [, k, raw] = m;
        if (process.env[k] === undefined) {
            process.env[k] = raw.replace(/^["']|["']$/g, '');
        }
    }
    return p;
}

async function main() {
    console.log(`${C.bold}大福食刻 · 启动自检${C.reset}`);
    console.log(`${C.dim}检查顺序与真实启动一致，任一步失败都能定位到具体环节${C.reset}`);

    /* ---------- 1. Node 版本 ---------- */
    head('[1] Node 环境');
    const major = Number(process.versions.node.split('.')[0]);
    if (major >= 18) ok(`Node ${process.versions.node}`);
    else bad(`Node ${process.versions.node} 太旧`, '需要 ≥ 18，升级 Node');

    /* ---------- 2. 环境变量 ---------- */
    head('[2] 配置');
    const envFile = load_env();
    if (envFile) ok(`找到 .env：${envFile}`);
    else soft('没有 .env 文件，将使用 compose/代码里的默认值', '默认值是课程演示弱口令，公网部署前必须建 .env 改掉');

    const debug = process.env.DEBUG === 'true';
    if (debug) soft('DEBUG=true', '验证码会明文下发，仅本地调试可用，生产必须 false');
    else ok('DEBUG 未开启（生产口径正确）');

    const jwt = process.env.JWT_SECRET;
    if (!jwt) soft('未设 JWT_SECRET，将用默认值', '公网部署必须设强随机串');
    else if (jwt.length < 16) soft(`JWT_SECRET 只有 ${jwt.length} 字符，偏短`, '建议 ≥ 32 字符')
    else ok(`JWT_SECRET 已设置（${jwt.length} 字符）`);

    const dbName = process.env.DB_NAME || 'dafu_shike';
    info(`DB_NAME = ${dbName}`);
    if (dbName === 'dafu') ok('连的是旧链库（dafu），符合日常开发口径');
    else if (dbName === 'dafu_shike') {
        info('注意：默认入口 index.js 连 dafu_shike 会因 3.0 结构保护而拒绝启动');
        info('     要用 3.0 库请跑 npm run start:db3');
    }

    /* ---------- 3. 依赖是否装了 ---------- */
    head('[3] 依赖');
    const nm = path.resolve(__dirname, '../node_modules');
    if (fs.existsSync(nm)) ok('node_modules 存在');
    else bad('没装依赖', 'cd code/backend && npm ci');

    /* ---------- 4. 端口占用 ---------- */
    head('[4] 端口');
    const ports = [
        [Number(process.env.PORT || 3000), 'backend'],
        [Number(process.env.DB_PORT || 3306), 'MySQL'],
        [Number(process.env.REDIS_PORT || 6379), 'Redis'],
        [Number(process.env.MINIO_PORT || 9000), 'MinIO'],
    ];
    const portResult = {};
    for (const [port, name] of ports) {
        const busy = await probe_tcp(
            process.env[`${name.toUpperCase()}_HOST`] || '127.0.0.1',
            port, 800,
        );
        portResult[name] = busy;
        if (name === 'backend') {
            if (busy) soft(`${port} 已被占用（${name}）`, '可能已有一个后端在跑；开发模式要停掉旧的');
            else ok(`${port} 空闲（${name}）`);
        } else if (busy) ok(`${port} 可连（${name}）`);
        else bad(`${port} 连不上（${name}）`, '服务没起来：cd code && docker compose up -d ' + name.toLowerCase());
    }

    /* ---------- 5. 数据库可查 ---------- */
    head('[5] 数据库连通');
    if (!portResult.MySQL) {
        info('跳过（MySQL 端口不通）');
    } else {
        try {
            const mysql = require('mysql2/promise');
            const conn = await mysql.createConnection({
                host: process.env.DB_HOST || '127.0.0.1',
                port: Number(process.env.DB_PORT || 3306),
                user: process.env.DB_USER || 'root',
                password: process.env.DB_PASSWORD || 'dafu_root_2026',
                connectTimeout: 3000,
            });
            const [rows] = await conn.query(
                'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = "BASE TABLE"',
                [dbName],
            );
            const n = rows.length;
            if (n === 0) {
                soft(`库 ${dbName} 还没有表`, '首次启动会自动建表并灌种子，直接 up 即可');
            } else {
                ok(`库 ${dbName} 有 ${n} 张表`);
                const names = new Set(rows.map((r) => r.TABLE_NAME));
                // 旧链和 3.0 链的标志表
                if (names.has('location') && names.has('rating_detail')) {
                    soft('检测到 3.0 结构标志表（location / rating_detail）',
                        '若用 index.js 启动会被拒绝；这是保护机制');
                }
                if (names.has('canteen') && names.has('review')) ok('旧链核心表齐全');
                else bad('缺旧链核心表（canteen / review）', '库结构不完整，考虑 down -v 重建');
            }
            await conn.end();
        } catch (e) {
            bad(`连不上数据库：${e.message}`, '检查 .env 里的 DB_PASSWORD 是否和数据卷的密码一致');
        }
    }

    /* ---------- 6. API 健康检查 ---------- */
    head('[6] API 健康');
    const apiPort = Number(process.env.PORT || 3000);
    const healthy = await new Promise((resolve) => {
        const req = require('http').get(
            { host: '127.0.0.1', port: apiPort, path: '/api/health', timeout: 3000 },
            (res) => {
                let body = '';
                res.on('data', (c) => { body += c; });
                res.on('end', () => resolve({ status: res.statusCode, body }));
            },
        );
        req.on('timeout', () => { req.destroy(); resolve(null); });
        req.on('error', () => resolve(null));
    });

    if (!healthy) {
        info('后端没在跑（这在启动前是正常的）');
    } else if (healthy.status === 200) {
        try {
            const j = JSON.parse(healthy.body);
            if (j.code === 0) ok(`/api/health 正常：${JSON.stringify(j.data)}`);
            else bad(`/api/health 返回非 0 业务码：${healthy.body}`);
        } catch {
            bad(`/api/health 返回的不是 JSON：${healthy.body.slice(0, 100)}`);
        }
    } else {
        bad(`/api/health 返回 HTTP ${healthy.status}`);
    }

    /* ---------- 汇总 ---------- */
    console.log('');
    if (failures === 0 && warnings === 0) {
        console.log(`${C.green}${C.bold}全部通过，可以启动。${C.reset}`);
        console.log(`${C.dim}  cd code && docker compose up -d --build${C.reset}`);
    } else if (failures === 0) {
        console.log(`${C.yellow}${C.bold}可启动，但有 ${warnings} 条提醒。${C.reset}`);
    } else {
        console.log(`${C.red}${C.bold}发现 ${failures} 个阻塞问题，先修再启动。${C.reset}`);
        if (warnings) console.log(`${C.yellow}另有 ${warnings} 条提醒。${C.reset}`);
    }
    process.exitCode = failures > 0 ? 1 : 0;
}

main().catch((e) => {
    console.error(`\n${C.red}自检脚本自身出错：${e.message}${C.reset}`);
    console.error(e.stack);
    process.exitCode = 1;
});
