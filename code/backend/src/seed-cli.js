/**
 * 一次性种子脚本（仅用于离线部署的「空库首次初始化」）：
 * 复用 Node 版启动时的全部幂等步骤（建表自愈 → AI 供应商/模型表 → 封面自愈 → 词库 → 种子数据 → Beta 缺口补数），
 * 不启动 HTTP 服务、不启动定时任务，跑完即退出。
 *
 * 用法（deploy 目录）：
 *   docker compose --profile seed run --rm seed
 * 或在 Node 镜像内：node src/seed-cli.js
 *
 * 幂等：库里已有用户时 seed_if_empty 会跳过种子导入；seed_beta_gaps 本身幂等。
 */
const { pool, query } = require('./db/pool');
const { ensure_bucket } = require('./db/minio');
const { load_dfa_from_db } = require('./utils/dfa');
const boot = require('./index');

async function run() {
    console.log('[seed-cli] 开始：检查表结构 → 种子数据');
    await boot.wait_db();
    await boot.reject_db3_in_legacy();
    await boot.ensure_schema();
    await boot.ensure_position_columns();
    await boot.ensure_upgrade_columns();
    await boot.ensure_ai_providers();
    await boot.ensure_ai_models();
    await ensure_bucket();
    // 封面自愈：把镜像内置的 cover/（147）+ store/（18）补齐到 MinIO 空桶
    await require('./seed/seed-media').ensure_seed_media();
    await boot.seed_words();
    await load_dfa_from_db(query);

    // 空库时导入种子；已有数据自动跳过
    await require('./seed/seed').seed_if_empty();

    // Beta 缺口数据补齐（幂等）
    await require('./seed/seed-beta-gaps').seed_beta_gaps();

    console.log('[seed-cli] 完成');
}

run()
    .then(async () => {
        await pool.end().catch(() => {});
        process.exit(0);
    })
    .catch(async (e) => {
        console.error('[seed-cli] 失败:', e && e.stack ? e.stack : e);
        await pool.end().catch(() => {});
        process.exit(1);
    });
