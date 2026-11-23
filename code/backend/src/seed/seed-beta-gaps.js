/**
 * Beta 缺口数据补齐（幂等，可在已有库上反复执行）
 *
 * 背景：D2 结束时实测发现 6 类数据为空/缺失，导致对应用户故事「有页面没内容」：
 *   T-10 / T-24b  外卖第五类点位（canteen.type = 4）0 个
 *   T-13 / AC19   点赞记录（review_like）0 条 → 通知合并链路无数据可验
 *   T-18 / AC20   社区长帖（post）与单层评论（post_comment）0 条
 *   T-09 / AC06   收藏分组（favorite_group）0 组 → favorite.list_type 全为 0
 *   T-12 / AC17   口味画像需要 ≥5 条行为才有样本，演示账号无行为
 *   P0-3          60 个点位里 4 个食堂无坐标
 *
 * 数据来源口径（不编造）：
 *   - 外卖点位：取 real-data.json 中**真实采集且被打上「可外卖」标签**的学生街/周边门店，
 *     以 type=4 建成「外卖配送」点位，坐标、地址沿用原采集值（source 见 real-data.json）。
 *   - 社区帖 / 评论 / 点赞 / 收藏分组：演示语料（与 seed.js 的评价语料同口径，人工撰写拟真），
 *     仅用于让页面与通知链路有内容，不作为真实用户行为统计。
 *   - 4 个食堂坐标：真实采集缺失，取「同园区已有点位几何中心 + 确定性微偏移」估算，
 *     落库时在 location 后追加标注，便于后续实测校准。
 */
const { query, query_one } = require('../db/pool');
const REAL = require('./real-data.json');
const { of } = require('../utils/logger');

const log = of('[seed:beta]');

/* ---------------- 工具 ---------------- */

let _seed = 20261116;
/**
 * 可复现随机（LCG，同 seed.js 口径）
 * @returns {number} 0-1
 */
function rand() {
    _seed = (_seed * 1103515245 + 12345) % 2147483648;
    return _seed / 2147483648;
}

/**
 * 闭区间随机整数
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function rand_int(min, max) {
    return min + Math.floor(rand() * (max - min + 1));
}

/**
 * 从数组取一个
 * @param {Array} arr
 * @returns {*}
 */
function pick(arr) {
    return arr[Math.floor(rand() * arr.length)];
}

/* ---------------- 1. 外卖第五类点位（T-10 / T-24b） ---------------- */

/** 外卖点位默认人均（取自原门店采集值或邻近区间） */
const TAKEOUT_PICK = [
    '盛茂源东北饺子馆', '陈记片皮鸭', '临榆炸鸡腿（学生街店）', '刘记肉夹馍',
    '可可烘焙', '莆田卤面·天九湾炝肉·山里炝粉', '有饭料理店', '桥头排骨',
];

/**
 * 按「可外卖」标签的真实门店建 type=4 点位（幂等：按点位名判重）
 *
 * 注意 `canteen.name` 是全局唯一键（SHOW INDEX 可见 name non_unique=0），
 * 所以外卖点位不能与堂食点位同名，统一加「（外卖）」后缀；
 * 档口与菜品直接复用该门店的真实菜单，保证点进去有内容可看。
 * @returns {Promise<number>} 新建条数
 */
async function ensure_takeout_canteens() {
    const pool = REAL.places.filter((p) => (p.tags || []).includes('可外卖'));
    const targets = TAKEOUT_PICK
        .map((n) => pool.find((p) => p.name === n))
        .filter(Boolean);
    let made = 0;
    for (const p of targets) {
        const name = `${p.name}（外卖）`;
        const exists = await query_one('SELECT id FROM canteen WHERE name = ?', [name]);
        if (exists) continue;
        // 地址里带「｜营业 …」分隔，落库只留地址段
        const addr = String(p.location || '').split('｜')[0].trim();
        const r = await query(
            `INSERT INTO canteen (name, type, campus, location, avg_price, business_hours, lat, lng, tags, enabled)
             VALUES (?, 4, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [name, '旗山校区', addr, p.avg_price == null ? null : Number(p.avg_price),
                (p.business_hours || null), p.lat == null ? null : Number(p.lat), p.lng == null ? null : Number(p.lng),
                JSON.stringify(['外卖', '可配送', ...(p.tags || []).filter((t) => t !== '可外卖').slice(0, 4)])]
        );
        const canteenId = r.insertId;
        // 复用真实菜单：档口 + 菜品（估算价保持 is_estimated 标注）
        for (const st of (p.stations || [])) {
            const cover = 'preset:rice';
            const rs = await query(
                'INSERT INTO station (canteen_id, name, category, cover_object_key, lat, lng) VALUES (?, ?, ?, ?, ?, ?)',
                [canteenId, String(st.name || '外卖档口').slice(0, 64), String(st.category || '综合').slice(0, 32),
                    cover, p.lat == null ? null : Number(p.lat), p.lng == null ? null : Number(p.lng)]
            );
            for (const d of (st.dishes || [])) {
                if (!d.name) continue;
                await query(
                    `INSERT INTO dish (station_id, name, price, price_unit, is_estimated, taste_tags, taboo_tags, cover_object_key, first_seen_at)
                     VALUES (?, ?, ?, ?, ?, ?, '', ?, NOW() - INTERVAL 30 DAY)`,
                    [rs.insertId, String(d.name).slice(0, 64), Number(d.price || 0).toFixed(1),
                        String(d.unit || '元').slice(0, 16), d.estimated ? 1 : 0, '', cover]
                );
            }
        }
        made++;
    }
    log.info(`外卖点位（type=4）新建 ${made} 个（候选真实「可外卖」POI ${pool.length} 个，档口/菜品复用真实菜单）`);
    return made;
}

/* ---------------- 2. 4 个食堂坐标补录（P0-3） ---------------- */

/**
 * 真实采集缺坐标的 4 个食堂：取同园区（type=0）已有点位的几何中心 + 确定性微偏移。
 * 偏移量按名称哈希分配，保证重跑结果一致、且不与现有点位重叠。
 * @returns {Promise<number>} 补齐条数
 */
async function ensure_canteen_coords() {
    const missing = await query(
        'SELECT id, name FROM canteen WHERE type = 0 AND (lat IS NULL OR lng IS NULL) ORDER BY id'
    );
    if (!missing.length) return 0;
    const anchors = await query(
        'SELECT lat, lng FROM canteen WHERE type = 0 AND lat IS NOT NULL AND lng IS NOT NULL'
    );
    if (!anchors.length) return 0;
    const avgLat = anchors.reduce((s, a) => s + Number(a.lat), 0) / anchors.length;
    const avgLng = anchors.reduce((s, a) => s + Number(a.lng), 0) / anchors.length;
    let fixed = 0;
    for (const c of missing) {
        // 名称字符和 → 稳定的四象限偏移（±0.0006 ≈ 60m 量级），避免 4 个点叠在一起
        const h = [...c.name].reduce((s, ch) => s + ch.codePointAt(0), 0);
        const dLat = ((h % 5) - 2) * 0.0006;
        const dLng = ((Math.floor(h / 5) % 5) - 2) * 0.0006;
        await query(
            `UPDATE canteen
                SET lat = ?, lng = ?,
                    location = CONCAT(COALESCE(location, '旗山校区生活区'), '（坐标同园区估算，待实测校准）')
              WHERE id = ?`,
            [Number((avgLat + dLat).toFixed(7)), Number((avgLng + dLng).toFixed(7)), c.id]
        );
        fixed++;
    }
    log.info(`食堂坐标补录 ${fixed} 个（同园区几何中心 + 微偏移，已标注待实测）`);
    return fixed;
}

/* ---------------- 3. 社区长帖 + 单层评论（T-18 / AC20） ---------------- */

/** 社区帖语料（演示，人工撰写拟真） */
const POST_TEXTS = [
    ['紫荆园三楼新开了一家酸菜鱼，人均 16 元能吃到两份，鱼片给得实在，酸菜够味但不齁。排队大概 8 分钟，中午 12 点前到不用等。', ['紫荆园', '酸菜鱼', '性价比']],
    ['学生街 C2 那家东北串吧晚上十点后开始打折，烤鸡架 10 块 3 个，适合几个同学拼单。就是烟有点大，建议外带。', ['学生街', '烧烤', '夜宵']],
    ['连着吃了一周食堂，总结一下：一区的丁香园出品最稳，三区的芙蓉园分量最大，紫荆园捷祥的烧腊是隐藏菜单。', ['食堂对比', '一区', '三区']],
    ['今天在点评圈看到一个同学推荐刘记肉夹馍，去试了下确实不错，饼是现烤的，腊汁给得足。缺点是要等 10 分钟。', ['肉夹馍', '学生街', '回头客']],
    ['求推荐：最近在控糖，学校附近有没有少油少盐又管饱的店？预算 15 以内，感谢。', ['求助', '控糖', '少油']],
    ['发现一个规律：同一家店在食堂档口和外卖点位的价格差大概 2-3 块，外卖多的是打包费和配送，赶时间可以接受。', ['外卖', '价格对比', '观察']],
];

/** 评论语料（单层，不盖楼） */
const COMMENT_TEXTS = [
    '同感，我上周去也是这个价。',
    '这家我也吃过，分量确实可以。',
    '收藏了，周末去试试。',
    '请问晚上几点关门？',
    '学生街那边停车不太方便，建议骑车。',
    '补充一下，现在好像涨了一块钱。',
    '楼主说得对，性价比很高。',
    '控糖的话可以看看一区的清蒸窗口。',
];

/**
 * 建社区帖与单层评论（幂等：帖按内容判重；每条帖的评论数取「确定性目标值」，够了就跳过）
 * 目标值 = 1 + (post_id % 3)，与运行次数无关，因此重跑不再追加。
 * @returns {Promise<{posts:number, comments:number}>}
 */
async function ensure_community() {
    const users = await query('SELECT id FROM `user` WHERE status = 0 ORDER BY id LIMIT 8');
    if (!users.length) return { posts: 0, comments: 0 };
    let posts = 0;
    let comments = 0;
    for (const [i, [content, topics]] of POST_TEXTS.entries()) {
        const author = users[i % users.length].id;
        const exists = await query_one(
            'SELECT id FROM post WHERE user_id = ? AND content = ? AND deleted_at IS NULL',
            [author, content]
        );
        let pid = exists && exists.id;
        if (!pid) {
            const r = await query(
                `INSERT INTO post (user_id, content, topics, images, like_count, comment_count, status, created_at)
                 VALUES (?, ?, ?, NULL, 0, 0, 0, NOW() - INTERVAL ? DAY)`,
                [author, content, JSON.stringify(topics), i]
            );
            pid = r.insertId;
            posts++;
        }
        // 目标评论数固定，避免每次重跑都往老帖里塞新评论
        const target = 1 + (Number(pid) % 3);
        const cur = await query_one(
            'SELECT COUNT(*) c FROM post_comment WHERE parent_type = 1 AND parent_id = ? AND status = 0',
            [pid]
        );
        const have = Number(cur ? cur.c : 0);
        for (let k = have; k < target; k++) {
            const cu = users[(i + k + 1) % users.length].id;
            const text = COMMENT_TEXTS[(i + k) % COMMENT_TEXTS.length];
            await query(
                `INSERT INTO post_comment (parent_type, parent_id, user_id, content, reply_to_comment_id, status, created_at)
                 VALUES (1, ?, ?, ?, NULL, 0, NOW() - INTERVAL ? DAY)`,
                [pid, cu, text, (i + k) % 5]
            );
            comments++;
        }
    }
    // 回写计数（与真实行数一致，避免列表显示的 comment_count 是假的 0）
    await query(
        `UPDATE post p SET p.comment_count = (
            SELECT COUNT(*) FROM post_comment c WHERE c.parent_type = 1 AND c.parent_id = p.id AND c.status = 0
        )`
    );
    log.info(`社区帖新建 ${posts} 条 / 单层评论新建 ${comments} 条（计数已按真实行数回写）`);
    return { posts, comments };
}

/* ---------------- 4. 点赞（T-13 / AC19） ---------------- */

/**
 * 给已发布评价点赞（收敛式幂等：每条评价的目标赞数 = review_id % 5，够了就跳过）
 * 目标值与运行次数无关，重跑不会继续加；用户按 id 步进取，保证分布确定。
 * @returns {Promise<number>} 本次新增点赞数
 */
async function ensure_likes() {
    const users = await query('SELECT id FROM `user` WHERE status = 0 ORDER BY id');
    const reviews = await query('SELECT id FROM review WHERE status = 0 ORDER BY id LIMIT 120');
    if (users.length < 2 || !reviews.length) return 0;
    let made = 0;
    for (const rv of reviews) {
        const target = Number(rv.id) % Math.min(5, users.length);
        const cur = await query_one('SELECT COUNT(*) c FROM review_like WHERE review_id = ?', [rv.id]);
        let have = Number(cur ? cur.c : 0);
        for (let k = have; k < target; k++) {
            const u = users[(Number(rv.id) + k * 3) % users.length].id;
            const r = await query(
                'INSERT IGNORE INTO review_like (user_id, review_id) VALUES (?, ?)',
                [u, rv.id]
            );
            if (r.affectedRows) {
                have++;
                made++;
            }
        }
    }
    // review.like_count 冗余列按真实行数回写
    await query(
        `UPDATE review r SET r.like_count = (SELECT COUNT(*) FROM review_like l WHERE l.review_id = r.id)`
    );
    log.info(`评价点赞新增 ${made} 条（like_count 已按真实行数回写）`);
    return made;
}

/* ---------------- 5. 收藏分组（T-09 / AC06） ---------------- */

/**
 * 为每个学生建「常吃」分组，并给出确定性的收藏归类（收敛式幂等）：
 *   - 每个用户收藏按 created_at 排序后，前 2 条 → list_type=1（常吃，group_id 留 NULL）
 *   - 首个用户再加一个「想吃清单」自定义分组，接下来 2 条 → list_type=2 + group_id
 * 目标状态与运行次数无关：重跑时直接对齐到最后一次设定，不会继续搬。
 * @returns {Promise<{groups:number, moved:number}>}
 */
async function ensure_favorite_groups() {
    const users = await query('SELECT id FROM `user` WHERE status = 0 AND role = 0 ORDER BY id');
    let groups = 0;
    let moved = 0;
    for (const [i, u] of users.entries()) {
        const names = i === 0 ? ['常吃', '想吃清单'] : ['常吃'];
        const gidByName = {};
        for (const gname of names) {
            const exists = await query_one(
                'SELECT id FROM favorite_group WHERE user_id = ? AND group_name = ?',
                [u.id, gname]
            );
            if (exists) {
                gidByName[gname] = exists.id;
            } else {
                const r = await query('INSERT INTO favorite_group (user_id, group_name) VALUES (?, ?)', [u.id, gname]);
                gidByName[gname] = r.insertId;
                groups++;
            }
        }
        const favs = await query(
            'SELECT subject_type, subject_id, list_type, group_id FROM favorite WHERE user_id = ? ORDER BY created_at, subject_type, subject_id',
            [u.id]
        );
        // 逐条对齐目标状态
        for (const [idx, f] of favs.entries()) {
            let wantType = 0;
            let wantGroup = null;
            if (idx < 2) wantType = 1; // 常吃
            else if (idx < 4 && gidByName['想吃清单']) {
                wantType = 2; // 自定义分组
                wantGroup = gidByName['想吃清单'];
            }
            const same = Number(f.list_type) === wantType
                && (wantGroup === null ? f.group_id === null : Number(f.group_id) === Number(wantGroup));
            if (same) continue;
            const r = await query(
                `UPDATE favorite SET list_type = ?, group_id = ?
                  WHERE user_id = ? AND subject_type = ? AND subject_id = ?`,
                [wantType, wantGroup, u.id, f.subject_type, f.subject_id]
            );
            moved += r.affectedRows;
        }
    }
    log.info(`收藏分组新建 ${groups} 组 / 收藏归类对齐 ${moved} 条`);
    return { groups, moved };
}

/* ---------------- 6. 演示账号行为（T-12 / AC17 画像样本） ---------------- */

/**
 * 给一个演示账号造 ≥5 条行为（点评 + 收藏 + 打卡），使其口味画像可算出五维。
 * 只挑已存在的菜品/档口，写入真实 review（走 status=0 已发布口径）。
 * @param {string} username - 默认 zhangwl
 * @returns {Promise<number>} 新增行为条数
 */
async function ensure_demo_behaviors(username = 'zhangwl') {
    const u = await query_one('SELECT id FROM `user` WHERE username = ?', [username]);
    if (!u) {
        log.warn(`演示账号 ${username} 不存在，跳过画像样本造数`);
        return 0;
    }
    const dishes = await query(
        `SELECT d.id, d.station_id, s.category, c.type AS canteen_type
           FROM dish d JOIN station s ON s.id = d.station_id JOIN canteen c ON c.id = s.canteen_id
          WHERE d.status = 0 ORDER BY d.id LIMIT 12`
    );
    if (!dishes.length) return 0;
    const texts = [
        '味道不错，辣度刚好，分量对学生很友好。',
        '价格实惠，出餐快，适合赶课的时候来。',
        '偏咸了一点，其他都还行，会再来。',
        '这家的招牌确实值得点，汤头够味。',
        '清淡不油腻，减脂期间可以常来。',
        '排队有点久，但味道对得起这个等待。',
    ];
    let made = 0;
    for (const [i, d] of dishes.entries()) {
        const dup = await query_one(
            'SELECT id FROM review WHERE user_id = ? AND subject_type = 0 AND subject_id = ?',
            [u.id, d.id]
        );
        if (dup) continue;
        // 分项按维度配置给分：堂食点位含排队/环境，其余含配送/包装
        const isDine = [0, 1, 2, 3].includes(Number(d.canteen_type));
        const scores = isDine
            ? { taste: 4 + (i % 2), portion: 4, price: 4, queue: 3 + (i % 3), env: 4 }
            : { taste: 4, portion: 4, price: 4, delivery: 4, package: 3 };
        const overall = Number((Object.values(scores).reduce((a, b) => a + b, 0) / Object.keys(scores).length).toFixed(1));
        await query(
            `INSERT INTO review (user_id, subject_type, subject_id, overall_score, dimension_scores,
                                 content, is_anonymous, tags, status, status_reason, created_at)
             VALUES (?, 0, ?, ?, ?, ?, 0, ?, 0, '', NOW() - INTERVAL ? DAY)`,
            [u.id, d.id, overall, JSON.stringify(scores), texts[i % texts.length],
                i % 3 === 0 ? '偏辣' : '回头客', rand_int(1, 20)]
        );
        made++;
        if (made >= 8) break;
    }
    // 收藏行为（画像也吃收藏信号）
    const sts = await query('SELECT id FROM station ORDER BY id LIMIT 6');
    for (const s of sts) {
        await query(
            'INSERT IGNORE INTO favorite (user_id, subject_type, subject_id, list_type) VALUES (?, 1, ?, 0)',
            [u.id, s.id]
        );
    }
    log.info(`演示账号 ${username} 新增画像行为 ${made} 条评价 + ${sts.length} 条收藏`);
    return made;
}

/* ---------------- 6.5 点评 / 动态配图（让点评圈有图可展示） ---------------- */

/**
 * 给已发布点评与动态补演示配图，让「点评圈」瀑布流是有图的小红书式卡片流。
 * 图源复用菜品封面（`dish.cover_object_key`，同一个 MinIO 公共桶），不新增存储资源。
 * 覆盖口径：**全部**已发布点评（点评圈按热度排序，只补 id 靠前的会与展示批次错位）。
 * 幂等口径：点评按「该点评已有图则跳过」，动态按「images 非空则跳过」，重跑只补空缺。
 * @returns {Promise<{reviews:number, images:number, posts:number}>}
 */
async function ensure_review_images() {
    const dishes = await query(
        `SELECT cover_object_key FROM dish
          WHERE status = 0 AND cover_object_key IS NOT NULL AND cover_object_key <> ''
          ORDER BY id`
    );
    const keys = dishes.map((d) => d.cover_object_key);
    if (!keys.length) {
        log.warn('没有可用的菜品封面，跳过点评配图');
        return { reviews: 0, images: 0, posts: 0 };
    }

    const reviews = await query(
        `SELECT r.id FROM review r
          WHERE r.status = 0
            AND NOT EXISTS (SELECT 1 FROM review_image ri WHERE ri.review_id = r.id)
          ORDER BY r.id`
    );
    // 先展开成待插入行，再分批多值插入（500+ 条点评逐条 INSERT 太慢）
    const rows = [];
    reviews.forEach((r, i) => {
        const n = 1 + (i % 3); // 1–3 张，制造高低错落的瀑布流节奏
        for (let k = 0; k < n; k++) {
            // 37 / 113 与图源数量互质，尽量把图片摊开，避免同一张图扎堆
            rows.push([r.id, keys[(i * 37 + k * 113) % keys.length]]);
        }
    });
    for (let s = 0; s < rows.length; s += 200) {
        const chunk = rows.slice(s, s + 200);
        await query(
            `INSERT INTO review_image (review_id, object_key, status) VALUES ${chunk.map(() => '(?, ?, 0)').join(', ')}`,
            chunk.flat()
        );
    }

    // 动态：images 为空才补（1–2 张）
    const posts = await query(
        `SELECT id FROM post
          WHERE status = 0 AND deleted_at IS NULL
            AND (images IS NULL OR JSON_LENGTH(images) = 0)
          ORDER BY id`
    );
    for (const [i, p] of posts.entries()) {
        const a = keys[(i * 5) % keys.length];
        const arr = i % 2 === 0 ? [a] : [a, keys[(i * 5 + 11) % keys.length]];
        await query('UPDATE post SET images = ? WHERE id = ?', [JSON.stringify(arr), p.id]);
    }

    log.info(`点评配图 ${reviews.length} 条 / ${rows.length} 张；动态配图 ${posts.length} 条`);
    return { reviews: reviews.length, images: rows.length, posts: posts.length };
}

/* ---------------- 7. 举报队列（T-30 / AC09） ---------------- */

/**
 * 建举报演示数据（收敛式：按 (举报人, 对象) 判重；状态固定，重跑不追加）
 * @returns {Promise<number>}
 */
async function ensure_reports() {
    const users = await query('SELECT id FROM `user` WHERE status = 0 ORDER BY id');
    const reviews = await query('SELECT id FROM review WHERE status = 0 ORDER BY id LIMIT 12');
    if (users.length < 2 || !reviews.length) return 0;
    let made = 0;
    const specs = [
        [0, 'open', '垃圾广告'], [0, 'open', '虚假信息'], [0, 'open', '人身攻击'],
        [0, 'resolved', '抄袭搬运'], [0, 'rejected', '其他'],
    ];
    for (const [i, [subjectType, status, detail]] of specs.entries()) {
        const reporter = users[(i + 3) % users.length].id;
        const rid = reviews[i % reviews.length].id;
        const dup = await query_one(
            'SELECT id FROM report WHERE reporter_id = ? AND subject_type = ? AND subject_id = ?',
            [reporter, subjectType, rid]
        );
        if (dup) continue;
        await query(
            `INSERT INTO report (reporter_id, subject_type, subject_id, reason, detail, status, handled_by, handled_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [reporter, subjectType, rid, (i % 5) + 1, `${detail}（Beta 演示样例）`, status,
                status === 'open' ? null : 1, status === 'open' ? null : new Date().toISOString().slice(0, 19).replace('T', ' ')]
        );
        made++;
    }
    log.info(`举报演示数据新建 ${made} 条（open/resolved/rejected 三态齐全）`);
    return made;
}

/* ---------------- 8. 点位提交审核队列（T-30 / 众包审核） ---------------- */

/**
 * 建点位提交演示数据（按 payload.demo_key 判重，重跑不追加）
 * @returns {Promise<number>}
 */
async function ensure_point_submits() {
    const users = await query('SELECT id FROM `user` WHERE status = 0 ORDER BY id LIMIT 6');
    const canteen = await query_one('SELECT id FROM canteen WHERE type = 0 AND enabled = 1 ORDER BY id LIMIT 1');
    const station = await query_one('SELECT id FROM station WHERE status = 0 ORDER BY id LIMIT 1');
    if (!users.length || !canteen || !station) return 0;
    const rows = [
        { key: 'beta_demo_point', type: 0, target: null, payload: { demo_key: 'beta_demo_point', name: '生活区四区新食堂', type: 0, location: '生活区四区一楼（演示提交）', avgPrice: 14 } },
        { key: 'beta_demo_station', type: 1, target: canteen.id, payload: { demo_key: 'beta_demo_station', name: '新窗口·麻辣香锅', category: '川菜' } },
        { key: 'beta_demo_dish', type: 2, target: station.id, payload: { demo_key: 'beta_demo_dish', name: '香辣鸡腿饭', price: 13.5, tasteTags: '香辣', tabooTags: '' } },
        { key: 'beta_demo_vendor', type: 3, target: null, payload: { demo_key: 'beta_demo_vendor', name: '东门外未来档口', contact: '王同学', phone: '13800000000', position: '东门商业街', intro: '主营家常炒菜（演示提交）' } },
    ];
    let made = 0;
    for (const [i, r] of rows.entries()) {
        const dup = await query_one(
            'SELECT id FROM point_submit WHERE JSON_UNQUOTE(JSON_EXTRACT(payload, "$.demo_key")) = ?',
            [r.key]
        );
        if (dup) continue;
        await query(
            'INSERT INTO point_submit (submitter_id, submit_type, target_id, payload, audit_status) VALUES (?, ?, ?, ?, 0)',
            [users[i % users.length].id, r.type, r.target, JSON.stringify(r.payload)]
        );
        made++;
    }
    log.info(`点位提交演示数据新建 ${made} 条（点位/档口/菜品/入驻 4 类齐全）`);
    return made;
}

/* ---------------- 9. 通知（P1-4 / T-13 通知合并） ---------------- */

/**
 * 给演示账号补通知（含 2 条同类型点赞，用于验证「同类型在窗口内合并」）
 * 收敛式：按 (user_id, title, content) 判重。
 * @param {string} username
 * @returns {Promise<number>}
 */
async function ensure_notifications(username = 'zhangwl') {
    const u = await query_one('SELECT id FROM `user` WHERE username = ?', [username]);
    if (!u) return 0;
    const rows = [
        ['like', '你的点评收到新点赞', '同学给「红烧肉」的点评点了赞，去看看~', null, null, 1],
        ['like', '你的点评收到新点赞', '又有同学赞了你的点评，感谢分享！', null, null, 0],
        ['reply', '有人回复了你的点评', '「这家窗口的拌面确实好吃」——来自楼下评论', 'review', 1, 0],
        ['audit', '点评审核结果通知', '你的点评已通过审核并展示，谢谢你的真实反馈。', 'review', 2, 0],
        ['report', '举报处理结果', '你提交的举报已处理完成。', 'report', 1, 1],
    ];
    let made = 0;
    for (const [type, title, content, refType, refId, read] of rows) {
        const dup = await query_one(
            'SELECT id FROM notification WHERE user_id = ? AND title = ? AND content = ?',
            [u.id, title, content]
        );
        if (dup) continue;
        await query(
            `INSERT INTO notification (user_id, type, title, content, ref_type, ref_id, read_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, NOW() - INTERVAL 1 HOUR)`,
            [u.id, type, title, content, refType, refId, read ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null]
        );
        made++;
    }
    log.info(`演示账号 ${username} 通知新建 ${made} 条（含点赞合并样本）`);
    return made;
}

/* ---------------- 汇总入口 ---------------- */

/**
 * 依次补齐 6 类数据（每步幂等；单步失败不阻断后续）
 * @returns {Promise<Object>} 各项产出条数
 */
async function seed_beta_gaps() {
    const t0 = Date.now();
    log.info('===== Beta 缺口数据补齐开始 =====');
    const out = {};
    const steps = [
        ['takeout', ensure_takeout_canteens],
        ['coords', ensure_canteen_coords],
        ['community', ensure_community],
        ['likes', ensure_likes],
        ['favorite_groups', ensure_favorite_groups],
        ['demo_behaviors', () => ensure_demo_behaviors('zhangwl')],
        ['review_images', ensure_review_images],
        ['reports', ensure_reports],
        ['point_submits', ensure_point_submits],
        ['notifications', () => ensure_notifications('zhangwl')],
    ];
    for (const [key, fn] of steps) {
        try {
            out[key] = await fn();
        } catch (e) {
            out[key] = `失败：${e.message}`;
            log.error(`步骤 ${key} 失败：${e.message}`);
        }
    }
    log.info(`===== 补齐完成（${((Date.now() - t0) / 1000).toFixed(1)}s）：${JSON.stringify(out)} =====`);
    return out;
}

module.exports = {
    seed_beta_gaps,
    ensure_takeout_canteens,
    ensure_canteen_coords,
    ensure_community,
    ensure_likes,
    ensure_favorite_groups,
    ensure_demo_behaviors,
    ensure_review_images,
};

/* 直接执行：node src/seed/seed-beta-gaps.js */
if (require.main === module) {
    seed_beta_gaps()
        .then(() => process.exit(0))
        .catch((e) => {
            log.error(e.stack || e.message);
            process.exit(1);
        });
}
