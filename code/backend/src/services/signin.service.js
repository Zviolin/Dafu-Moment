/**
 * 每日签到服务（签到与商家打卡拆分）
 * - 一人一天一条（uk_signin_user_date 幂等硬约束），断签后连续天数重置为 1
 * - 7 天为一个展示周期：第 1-6 天每日 10 金币，第 7 天 50 金币
 * - 签到联动：写金币流水（biz_type=9 其他）+ 宠物投喂道具 +1；
 *   每日任务「打卡/签到」进度由 task.service 统计 user_signin（见 progress_of）
 */
const { query, query_one, get_conn } = require('../db/pool');
const { err } = require('../utils/api-error');
const { has_table } = require('../utils/schema');

/** 签到周期天数（与前端 7 格进度一致） */
const CYCLE_DAYS = 7;
/** 周期内每日奖励 */
const DAILY_REWARD = 10;
/** 周期第 7 天奖励 */
const CYCLE_REWARD = 50;

/**
 * 今日日期串（+08:00，YYYY-MM-DD）
 * @returns {string}
 */
function today_str() {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 指定日期的前一天（YYYY-MM-DD）
 * @param {string} day
 * @returns {string}
 */
function prev_day(day) {
    return new Date(Date.parse(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
}

/**
 * 表缺失时兜底建表（未执行 013 迁移的环境也能正常签到）
 * @returns {Promise<void>}
 */
async function ensure_table() {
    if (await has_table('user_signin')) return;
    await query(
        `CREATE TABLE IF NOT EXISTS \`user_signin\` (
            \`id\` BIGINT PRIMARY KEY AUTO_INCREMENT,
            \`user_id\` BIGINT NOT NULL,
            \`signin_date\` DATE NOT NULL,
            \`streak\` INT NOT NULL DEFAULT 1,
            \`reward_coins\` INT NOT NULL DEFAULT 0,
            \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY \`uk_signin_user_date\` (\`user_id\`, \`signin_date\`),
            KEY \`idx_signin_user\` (\`user_id\`, \`signin_date\`)
        ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`
    );
}

/**
 * 当前金币余额（无流水为 0）
 * @param {number} userId
 * @returns {Promise<number>}
 */
async function coin_balance(userId) {
    if (!(await has_table('coin_transaction'))) return 0;
    const row = await query_one(
        'SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1',
        [userId]
    );
    return Number(row ? row.balance_after : 0) || 0;
}

/**
 * 周期内某一天的奖励
 * @param {number} day 1-7
 * @returns {number}
 */
function reward_of(day) {
    return Number(day) === CYCLE_DAYS ? CYCLE_REWARD : DAILY_REWARD;
}

/**
 * 签到状态：今日是否已签、连续天数、7 天周期进度、金币
 * @param {number} userId
 * @returns {Promise<Object>}
 */
async function status(userId) {
    await ensure_table();
    const today = today_str();
    const yesterday = prev_day(today);
    const todayRow = await query_one(
        'SELECT id, streak, reward_coins FROM user_signin WHERE user_id = ? AND signin_date = ?',
        [userId, today]
    );
    const yesterdayRow = await query_one(
        'SELECT streak FROM user_signin WHERE user_id = ? AND signin_date = ?',
        [userId, yesterday]
    );
    const totalRow = await query_one(
        'SELECT COUNT(*) n FROM user_signin WHERE user_id = ?',
        [userId]
    );
    const signedToday = !!todayRow;
    // 连续天数：已签取当天记录；未签但昨天签过则保留昨日连续数，断签归零
    const streak = signedToday
        ? Number(todayRow.streak) || 1
        : (yesterdayRow ? Number(yesterdayRow.streak) || 0 : 0);
    // 周期位置：已签 = 当天在周期内的位置；未签 = 下一次签到将落到第几天
    const cycleDay = signedToday
        ? ((streak - 1) % CYCLE_DAYS) + 1
        : (streak % CYCLE_DAYS) + 1;
    const cycle = Array.from({ length: CYCLE_DAYS }, (_, i) => {
        const day = i + 1;
        let state = 'future';
        if (signedToday) state = day <= cycleDay ? 'signed' : 'future';
        else state = day < cycleDay ? 'signed' : (day === cycleDay ? 'today' : 'future');
        return { day, reward: reward_of(day), state };
    });
    return {
        signed_today: signedToday,
        streak,
        cycle_day: cycleDay,
        today_reward: signedToday
            ? Number(todayRow.reward_coins) || 0
            : reward_of(cycleDay),
        cycle,
        total_days: Number(totalRow ? totalRow.n : 0) || 0,
        coin_balance: await coin_balance(userId),
    };
}

/**
 * 今日签到：连续天数 + 金币流水 + 宠物投喂道具（同一事务）
 * @param {number} userId
 * @returns {Promise<Object>}
 */
async function sign(userId) {
    await ensure_table();
    const today = today_str();
    const yesterday = prev_day(today);
    const conn = await get_conn();
    try {
        await conn.beginTransaction();
        // 行锁用户，避免并发签到重复计算连续天数
        await conn.query('SELECT id FROM `user` WHERE id = ? FOR UPDATE', [userId]);
        const [exists] = await conn.query(
            'SELECT id FROM user_signin WHERE user_id = ? AND signin_date = ?',
            [userId, today]
        );
        if (exists.length) throw err.conflict('今天已经签到过了');

        const [yRows] = await conn.query(
            'SELECT streak FROM user_signin WHERE user_id = ? AND signin_date = ?',
            [userId, yesterday]
        );
        const streak = yRows.length ? (Number(yRows[0].streak) || 0) + 1 : 1;
        const cycleDay = ((streak - 1) % CYCLE_DAYS) + 1;
        const reward = reward_of(cycleDay);
        await conn.query(
            'INSERT INTO user_signin (user_id, signin_date, streak, reward_coins) VALUES (?, ?, ?, ?)',
            [userId, today, streak, reward]
        );

        // 金币流水：余额取上一行并串行（与任务/喂食同一口径）
        let balance = 0;
        if (await has_table('coin_transaction')) {
            const [coinRows] = await conn.query(
                'SELECT balance_after FROM coin_transaction WHERE user_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
                [userId]
            );
            balance = Number(coinRows.length ? coinRows[0].balance_after : 0) || 0;
            const next = balance + reward;
            await conn.query(
                `INSERT INTO coin_transaction (user_id, change_type, amount, biz_type, biz_id, balance_after, remark)
                 VALUES (?, 1, ?, 9, NULL, ?, '每日签到')`,
                [userId, reward, next]
            );
            balance = next;
        }

        // 宠物投喂道具：表缺失时跳过，不影响签到主流程
        let petProps = 0;
        if (await has_table('pet')) {
            await conn.query(
                'INSERT INTO pet (user_id, props) VALUES (?, 1) ON DUPLICATE KEY UPDATE props = props + 1',
                [userId]
            );
            const [petRows] = await conn.query('SELECT props FROM pet WHERE user_id = ?', [userId]);
            petProps = Number(petRows.length ? petRows[0].props : 0) || 0;
        }

        await conn.commit();
        return {
            signed: true,
            signin_date: today,
            streak,
            cycle_day: cycleDay,
            reward_coins: reward,
            coin_balance: balance,
            pet_props: petProps,
        };
    } catch (e) {
        await conn.rollback();
        if (e && e.code === 'ER_DUP_ENTRY') throw err.conflict('今天已经签到过了');
        throw e;
    } finally {
        conn.release();
    }
}

module.exports = { status, sign, CYCLE_DAYS, DAILY_REWARD, CYCLE_REWARD };
