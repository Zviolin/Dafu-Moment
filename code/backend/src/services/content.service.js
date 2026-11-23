/**
 * 内容底座服务：食堂/窗口/菜品浏览（筛选、排序、聚合摘要直读）、点位地图、推荐
 */
const config = require('../config');
const { query, query_one } = require('../db/pool');
const { err } = require('../utils/api-error');
const { page_int } = require('../utils/validate');
const dimension = require('./dimension.service');

const N = config.numbers;

/** 维度 key 白名单：仅小写字母开头的字母/数字/下划线（拼接 JSON 路径与列名，防注入） */
const SAFE_DIM_KEY = /^[a-z][a-z0-9_]{0,29}$/;

/**
 * tags JSON 防御解析：兼容 mysql2 已解析的数组与字符串两种形态，统一输出字符串数组
 * @param {*} v - JSON 列原始值
 * @returns {string[]}
 */
function parse_tags(v) {
    let arr = v;
    if (typeof arr === 'string') {
        try { arr = JSON.parse(arr); } catch { arr = []; }
    }
    if (!Array.isArray(arr)) return [];
    return arr.map((x) => String(x)).filter((x) => x.length > 0).slice(0, 8);
}

/** 点位基础排序（与搜索页「排序」组同口径）：最新 / 热门 / 价格 */
const CANTEEN_BASIC_SORTS = {
    new: 'c.id DESC',
    hot: 'IFNULL(ca.rc, 0) DESC, c.id ASC',
    priceAsc: 'c.avg_price IS NULL, c.avg_price ASC, c.id ASC',
    priceDesc: 'c.avg_price IS NULL, c.avg_price DESC, c.id ASC',
};

/**
 * 点位列表（03 §5.3）：type 筛选 + 维度排序 + 可选分页
 * 排序键由 review_dimension 配置驱动（comprehensive 综合 + 基础排序 + 各已配置维度 key），
 * 点位级均分取该点位下所有菜品的评价聚合（点位级 review_summary 无数据时也能生效）；
 * 旧口径 GET /canteens 传 page=null 返回全量数组（保持前端兼容）；
 * 文档口径 GET /api/points 传 page 返回 {list, total, page, size}
 * @param {number|null} type - 点位类型：0 校内食堂 / 1 永嘉天地 / 2 学生街 / 3 周边其他 / 4 外卖
 * @param {string} sort - 排序键：comprehensive / new / hot / priceAsc / priceDesc / 维度 key
 * @param {number|null} page - null 不分页（旧接口）；数字则按每页 10 条分页
 * @returns {Promise<Array|{list: Array, total: number, page: number, size: number}>}
 */
async function list_canteens(type, sort = 'comprehensive', page = null, filters = {}) {
    const dims = await dimension.all_dimensions();
    const dim_keys = dims.map((d) => d.key).filter((k) => SAFE_DIM_KEY.test(k));
    const sort_key = String(sort || 'comprehensive');
    // 排序键：综合 / 基础排序（最新、热门、价格）/ 后台评分维度
    const basic_sort = CANTEEN_BASIC_SORTS[sort_key];
    if (sort_key !== 'comprehensive' && !basic_sort && !dim_keys.includes(sort_key)) throw err.invalid('sort 取值不合法');
    const where = ['c.enabled = 1'];
    const params = [];
    if (type !== null && type !== undefined && type !== '') {
        where.push('c.type = ?');
        params.push(Number(type));
    }
    // 口味 / 忌口：按点位下在售菜品的标签命中（面板与搜索结果页共用同一套后台关键词）
    const taste = (Array.isArray(filters.taste) ? filters.taste : []).filter(Boolean).slice(0, 8);
    const taboo = (Array.isArray(filters.taboo) ? filters.taboo : []).filter(Boolean).slice(0, 8);
    if (taste.length) {
        where.push(`EXISTS (SELECT 1 FROM dish d JOIN station s ON s.id = d.station_id
            WHERE s.canteen_id = c.id AND d.status = 0
              AND (${taste.map(() => 'FIND_IN_SET(?, REPLACE(d.taste_tags, "，", ","))').join(' OR ')}))`);
        params.push(...taste);
    }
    if (taboo.length) {
        where.push(`EXISTS (SELECT 1 FROM dish d JOIN station s ON s.id = d.station_id
            WHERE s.canteen_id = c.id AND d.status = 0
              AND (${taboo.map(() => 'FIND_IN_SET(?, REPLACE(d.taboo_tags, "，", ","))').join(' OR ')}))`);
        params.push(...taboo);
    }
    // 维度汇总列：dish 级评价（subject_type=0）的 dim_sums 按所属点位求和
    const dim_cols = dim_keys.map((k) =>
        `SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(sm.dim_sums, '$.${k}')) AS DECIMAL(10,2))) AS \`${k}_sum\``);
    // agg：点位级聚合（评价数 / 加权总分 / 各维求和），不改变行数
    const agg = `LEFT JOIN (
            SELECT s.canteen_id AS cid, SUM(sm.review_count) AS rc,
                   SUM(sm.rating_avg * sm.review_count) AS score_sum${dim_cols.length ? ', ' + dim_cols.join(', ') : ''}
            FROM review_summary sm
            JOIN dish d ON d.id = sm.subject_id
            JOIN station s ON s.id = d.station_id
            WHERE sm.subject_type = 0 AND sm.review_count > 0
            GROUP BY s.canteen_id
        ) ca ON ca.cid = c.id`;
    // base：LEFT JOIN 点位级聚合；综合分 = 加权总分 / 评价数，单维分 = 该维求和 / 评价数
    const base = `FROM canteen c
        LEFT JOIN review_summary pts ON pts.subject_type = 2 AND pts.subject_id = c.id
        ${agg}
        WHERE ${where.join(' AND ')}`;
    const select = `SELECT c.id, c.name, c.type, c.campus, c.location, c.avg_price, c.cover_object_key,
                c.lat, c.lng, c.tags,
                (SELECT COUNT(*) FROM station s WHERE s.canteen_id = c.id AND s.status < 2) AS station_count,
                (SELECT ROUND(AVG(sm.rating_avg), 2) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                  WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS avg_score,
                (SELECT SUM(sm.review_count) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                  WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS review_count,
                pts.rating_avg AS point_rating_avg`;
    const sort_expr = sort_key === 'comprehensive'
        ? '(IFNULL(ca.score_sum, 0) / NULLIF(ca.rc, 0))'
        : (basic_sort || `(IFNULL(ca.\`${sort_key}_sum\`, 0) / NULLIF(ca.rc, 0))`);
    // 排序：基础排序自带完整排序子句；综合 / 维度按分值降序，同分按 type/id 稳定输出
    const orderBy = basic_sort
        ? `ORDER BY ${basic_sort}, c.type ASC`
        : `ORDER BY ${sort_expr} DESC, c.type ASC, c.id ASC`;

    if (page === null) {
        const rows = await query(`${select} ${base} ${orderBy}`, params);
        return rows.map((r) => ({ ...r, tags: parse_tags(r.tags) }));
    }
    const totalRow = await query_one(`SELECT COUNT(*) c ${base}`, params);
    const rows = await query(
        `${select} ${base} ${orderBy} LIMIT ? OFFSET ?`,
        [...params, 10, (page - 1) * 10]
    );
    return {
        list: rows.map((r) => ({ ...r, tags: parse_tags(r.tags) })),
        total: Number(totalRow.c),
        page,
        size: 10,
    };
}

/**
 * 点位地图（03 §5.3 + T-31 档口级标记）：在架且有坐标的点位按 campus 分组，
 * 另有导览坐标的营业档口出档口级标记；标记带 kind（canteen/station），前端按 kind 分流详情页
 * @returns {Promise<Array<{area: string, points: Array<{id, name, lat, lng, type, kind, canteenId?}>}>>}
 */
async function points_map() {
    const rows = await query(
        `SELECT id, name, type, campus, lat, lng FROM canteen
         WHERE enabled = 1 AND lat IS NOT NULL AND lng IS NOT NULL
         ORDER BY campus, id`
    );
    const stations = await query(
        `SELECT s.id, s.name, s.lat, s.lng, s.canteen_id, c.campus, c.type
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         WHERE s.status < 2 AND c.enabled = 1 AND s.lat IS NOT NULL AND s.lng IS NOT NULL
         ORDER BY s.id`
    );
    const areas = [];
    const byCampus = new Map();
    const group_of = (campus) => {
        if (!byCampus.has(campus)) {
            const group = { area: campus, points: [] };
            byCampus.set(campus, group);
            areas.push(group);
        }
        return byCampus.get(campus);
    };
    for (const r of rows) {
        group_of(r.campus).points.push({
            id: r.id, name: r.name, lat: Number(r.lat), lng: Number(r.lng), type: Number(r.type), kind: 'canteen',
        });
    }
    for (const s of stations) {
        group_of(s.campus).points.push({
            id: s.id, name: s.name, lat: Number(s.lat), lng: Number(s.lng),
            type: Number(s.type), kind: 'station', canteenId: s.canteen_id,
        });
    }
    return areas;
}

/**
 * 食堂详情（窗口列表 + 动态公告聚合）
 * @param {number} id
 */
async function canteen_detail(id) {
    const canteen = await query_one(
        'SELECT id, name, type, campus, location, avg_price, business_hours, cover_object_key, tags FROM canteen WHERE id = ? AND enabled = 1',
        [id]
    );
    if (!canteen) throw err.not_found('食堂不存在');
    // tags JSON 防御解析后输出字符串数组
    canteen.tags = parse_tags(canteen.tags);
    const stations = await query(
        `SELECT s.id, s.name, s.category, s.status,
                sm.rating_avg, sm.review_count
         FROM station s
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.canteen_id = ? AND s.status < 2 ORDER BY s.id`,
        [id]
    );
    const posts = await query(
        `SELECT p.id, p.station_id, s.name AS station_name, p.type, p.content, p.created_at
         FROM station_post p JOIN station s ON s.id = p.station_id
         WHERE s.canteen_id = ? AND (p.ends_at IS NULL OR p.ends_at > NOW())
         ORDER BY p.created_at DESC LIMIT 20`,
        [id]
    );
    return { canteen, stations, posts };
}

/**
 * 窗口详情（菜品列表 + summary + 公告）
 * @param {number} id
 */
async function station_detail(id) {
    const station = await query_one(
        `SELECT s.id, s.canteen_id, s.name, s.category, s.status, s.cover_object_key,
                c.name AS canteen_name, c.type AS canteen_type
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         WHERE s.id = ? AND s.status < 2`,
        [id]
    );
    if (!station) throw err.not_found('窗口不存在或已下架');
    const summaryRow = await query_one(
        'SELECT review_count, rating_avg, dim_sums, hist_1, hist_2, hist_3, hist_4, hist_5 FROM review_summary WHERE subject_type = 1 AND subject_id = ?',
        [id]
    );
    const summary = parse_summary(summaryRow);
    const dishes = await query(
        `SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.taste_tags, d.taboo_tags, d.cover_object_key,
                d.is_recommended AS isRecommended, sm.rating_avg, sm.review_count
         FROM dish d LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.station_id = ? AND d.status = 0 ORDER BY d.id`,
        [id]
    );
    // 推荐菜（03 §5.3）：is_recommended=1 优先（按均分排），不足 3 个按 rating_avg 补齐，无评价按 id 取前 3
    const recommendedRows = await query(
        `SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.cover_object_key, d.is_recommended AS isRecommended,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         FROM dish d LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.station_id = ? AND d.status = 0
         ORDER BY d.is_recommended DESC, sm.rating_avg DESC, sm.review_count DESC, d.id ASC
         LIMIT 3`,
        [id]
    );
    const recommended = recommendedRows.map((d) => ({
        id: d.id,
        name: d.name,
        price: Number(d.price),
        priceUnit: d.price_unit || '元',
        isEstimated: Number(d.is_estimated) === 1,
        coverObjectKey: d.cover_object_key,
        isRecommended: Number(d.isRecommended) === 1,
        ratingAvg: Number(d.rating_avg),
        reviewCount: Number(d.review_count),
    }));
    const posts = await query(
        `SELECT id, type, content, created_at FROM station_post
         WHERE station_id = ? AND (ends_at IS NULL OR ends_at > NOW())
         ORDER BY created_at DESC LIMIT 10`,
        [id]
    );
    return { station, summary, dishes, posts, recommended };
}

/**
 * 聚合摘要行规范化：dim_sums 为 JSON 列（mysql2 返回字符串），解析为对象后输出
 * @param {Object|null} row - review_summary 行
 * @returns {Object|null}
 */
function parse_summary(row) {
    if (!row) return null;
    let dimSums = row.dim_sums;
    if (typeof dimSums === 'string') {
        try { dimSums = JSON.parse(dimSums); } catch { dimSums = {}; }
    }
    return { ...row, dim_sums: dimSums || {} };
}

/**
 * 菜品多维筛选列表
 * @param {Object} f - {canteenId, stationId, canteenType, q, taste[], taboo[], priceMin, priceMax, ratingMin, recommended, sort, businessStatus, page, pageSize}
 */
async function filter_dishes(f) {
    const page = page_int(f.page, 1);
    const pageSize = Math.min(page_int(f.pageSize, 12), 50);
    // 营业状态：open 仅营业中（status=0）/ closed 仅休息中（status=1）/ all 或缺省为未下架（status<2）
    const businessStatus = (f.businessStatus === undefined || f.businessStatus === null || f.businessStatus === '')
        ? 'all' : String(f.businessStatus);
    if (!['open', 'closed', 'all'].includes(businessStatus)) throw err.invalid('businessStatus 取值不合法');
    const stationCond = businessStatus === 'open'
        ? 's.status = 0'
        : (businessStatus === 'closed' ? 's.status = 1' : 's.status < 2');
    const where = ['d.status = 0'];
    const params = [];
    if (f.stationId) {
        where.push('d.station_id = ?');
        params.push(f.stationId);
    }
    if (f.canteenId) {
        where.push('s.canteen_id = ?');
        params.push(f.canteenId);
    }
    if (f.canteenType !== undefined && f.canteenType !== null && f.canteenType !== '') {
        const canteenType = Number(f.canteenType);
        if (![0, 1, 2, 3, 4].includes(canteenType)) throw err.invalid('canteenType 取值不合法');
        where.push('c.type = ?');
        params.push(canteenType);
    }
    if (f.category) {
        where.push('s.category = ?');
        params.push(f.category);
    }
    if (String(f.q || '').trim()) {
        // 关键词覆盖面：菜名 / 档口名 / 品类 / 点位名 / 口味标签 / 忌口标签（不再只匹配菜名）
        const kw = `%${String(f.q).trim()}%`;
        where.push(`(d.name LIKE ? OR s.name LIKE ? OR s.category LIKE ? OR c.name LIKE ?
            OR d.taste_tags LIKE ? OR d.taboo_tags LIKE ?)`);
        params.push(kw, kw, kw, kw, kw, kw);
    }
    if (f.recommended === true || f.recommended === '1' || f.recommended === 'true') {
        where.push('d.is_recommended = 1');
    }
    for (const t of f.taste || []) {
        where.push('FIND_IN_SET(?, REPLACE(d.taste_tags, " ", ""))');
        params.push(t);
    }
    for (const t of f.taboo || []) {
        where.push('FIND_IN_SET(?, REPLACE(d.taboo_tags, " ", ""))');
        params.push(t);
    }
    if (f.priceMin !== undefined && f.priceMin !== null && f.priceMin !== '') {
        where.push('d.price >= ?');
        params.push(Number(f.priceMin));
    }
    if (f.priceMax !== undefined && f.priceMax !== null && f.priceMax !== '') {
        where.push('d.price <= ?');
        params.push(Number(f.priceMax));
    }
    if (f.ratingMin) {
        where.push('sm.rating_avg >= ? AND sm.review_count >= 3');
        params.push(Number(f.ratingMin));
    }
    if (f.ratingMax !== undefined && f.ratingMax !== null && f.ratingMax !== '' && Number(f.ratingMax) < 5) {
        where.push('sm.rating_avg <= ? AND sm.review_count >= 3');
        params.push(Number(f.ratingMax));
    }

    // 每个排序都补 id 兜底：同分/同价行分页时顺序稳定，滚动加载不会重复或漏项
    let orderBy = {
        comprehensive: 'sm.rating_avg DESC, sm.review_count DESC, d.id ASC',
        new: 'd.first_seen_at DESC, d.id DESC',
        hot: 'sm.review_count DESC, d.id ASC',
        priceAsc: 'd.price ASC, d.id ASC',
        priceDesc: 'd.price DESC, d.id ASC',
    }[f.sort || 'comprehensive'];
    if (!orderBy) {
        // 「优先」维度排序：按该维度单条评价均分（dim_sums 求和 / 评价数）降序
        const dims = await dimension.all_dimensions();
        const hit = dims.find((x) => x.key === String(f.sort) && SAFE_DIM_KEY.test(x.key));
        orderBy = hit
            ? `(IFNULL(CAST(JSON_UNQUOTE(JSON_EXTRACT(sm.dim_sums, '$.${hit.key}')) AS DECIMAL(12,2)), 0) / NULLIF(sm.review_count, 0)) DESC, sm.rating_avg DESC, d.id ASC`
            : 'sm.rating_avg DESC, sm.review_count DESC, d.id ASC';
    }

    const base = `FROM dish d
        JOIN station s ON s.id = d.station_id AND ${stationCond}
        JOIN canteen c ON c.id = s.canteen_id
        LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
        WHERE ${where.join(' AND ')}`;

    const total = await query_one(`SELECT COUNT(*) c ${base}`, params);
    const list = await query(
        `SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, d.taste_tags, d.taboo_tags, d.cover_object_key,
                d.is_recommended AS isRecommended,
                d.first_seen_at, s.name AS station_name, s.id AS station_id, c.id AS canteen_id, c.name AS canteen_name,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         ${base}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize]
    );
    return { list, total: Number(total.c), page, pageSize };
}

/**
 * 菜品详情（summary 直读 + 标签聚合 + 封面）
 * @param {number} id
 */
async function dish_detail(id) {
    const dish = await query_one(
        `SELECT d.*, s.name AS station_name, s.id AS station_id, c.id AS canteen_id, c.name AS canteen_name, c.type AS canteen_type
         FROM dish d JOIN station s ON s.id = d.station_id JOIN canteen c ON c.id = s.canteen_id
         WHERE d.id = ? AND d.status = 0`,
        [id]
    );
    if (!dish) throw err.not_found('菜品不存在或已下架');
    // 推荐菜标记输出（d.* 含 snake_case 原始列，camelCase 副本供前端直用）
    dish.isRecommended = Number(dish.is_recommended) === 1;
    const summary = parse_summary(await query_one(
        'SELECT * FROM review_summary WHERE subject_type = 0 AND subject_id = ?',
        [id]
    ));
    // 标签云：评价 tags 频次 Top8
    const tagRows = await query(
        `SELECT tag, COUNT(*) c FROM (
            SELECT SUBSTRING_INDEX(SUBSTRING_INDEX(tags, ',', numbers.n), ',', -1) AS tag
            FROM review
            JOIN (SELECT 1 n UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5) numbers
              ON numbers.n <= LENGTH(tags) - LENGTH(REPLACE(tags, ',', '')) + 1
            WHERE subject_type = 0 AND subject_id = ? AND status = 0 AND tags <> ''
         ) t GROUP BY tag ORDER BY c DESC LIMIT 8`,
        [id]
    );
    // 首评实拍兜底封面
    const firstImg = await query_one(
        'SELECT object_key FROM review_image ri JOIN review r ON r.id = ri.review_id WHERE r.subject_type = 0 AND r.subject_id = ? AND ri.status = 0 LIMIT 1',
        [id]
    );
    return { dish, summary, tags: tagRows, fallbackCover: firstImg ? firstImg.object_key : null };
}

/**
 * 品类聚合（首页分类导航）：有在售菜品的窗口品类 + 菜品数
 * @returns {Promise<Array<{name:string,count:number}>>}
 */
async function list_categories() {
    const rows = await query(
        `SELECT s.category AS name, COUNT(*) AS count
         FROM station s
         JOIN dish d ON d.station_id = s.id AND d.status = 0
         WHERE s.status < 2 AND s.category <> ''
         GROUP BY s.category ORDER BY count DESC, name`
    );
    return rows.map((r) => ({ name: r.name, count: Number(r.count) }));
}

/**
 * 筛选项可用性（按真实在售菜品统计）：
 * 前端据此只展示有数据的点位类型 / 营业状态 / 推荐菜，避免出现「选了必空」的死选项
 * @returns {Promise<{canteenTypes: Array<{type:number,count:number}>, business:{open:number,closed:number}, recommended:number, categories: Array}>}
 */
async function filter_options() {
    const base = `FROM dish d
        JOIN station s ON s.id = d.station_id AND s.status < 2
        JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
        WHERE d.status = 0`;
    const typeRows = await query(`SELECT c.type, COUNT(*) cnt ${base} GROUP BY c.type ORDER BY c.type`);
    const statusRows = await query(`SELECT s.status, COUNT(*) cnt ${base} GROUP BY s.status`);
    const recRow = await query_one(`SELECT COUNT(*) cnt ${base} AND d.is_recommended = 1`);
    // 评分档位：与 filter_dishes 同口径（菜品均分 + 至少 3 条评价），无数据的档位前端隐藏
    const rating4 = await query_one(
        `SELECT COUNT(*) cnt FROM review_summary sm
         JOIN dish d ON d.id = sm.subject_id
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         WHERE sm.subject_type = 0 AND d.status = 0 AND sm.review_count >= 3 AND sm.rating_avg >= 4`
    );
    const rating45 = await query_one(
        `SELECT COUNT(*) cnt FROM review_summary sm
         JOIN dish d ON d.id = sm.subject_id
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         WHERE sm.subject_type = 0 AND d.status = 0 AND sm.review_count >= 3 AND sm.rating_avg >= 4.5`
    );
    const statusOf = (v) => Number(statusRows.find((r) => Number(r.status) === v)?.cnt || 0);
    return {
        canteenTypes: typeRows.map((r) => ({ type: Number(r.type), count: Number(r.cnt) })),
        business: { open: statusOf(0), closed: statusOf(1) },
        recommended: Number(recRow.cnt),
        ratings: [
            { min: 4, count: Number(rating4.cnt) },
            { min: 4.5, count: Number(rating45.cnt) },
        ],
        categories: await list_categories(),
    };
}

/**
 * 统一关键词搜索：点位/档口/菜品三组匹配（每组各设数量上限）
 * 匹配面：名称 + 位置 + 标签 + 营业时间 + 品类 + 口味/忌口标签；夜宵、早餐按营业时段扩展
 * @param {string} q - 关键词（已去空白）
 * @returns {Promise<{points: Array, stations: Array, dishes: Array}>}
 */
async function search_all(q) {
    const kw = `%${q}%`;
    // 场景词扩展：数据里没有「夜宵/早餐」词条时，用营业时段兜底匹配，避免搜什么都搜不到
    const sceneExpr = /夜宵|宵夜/.test(q)
        ? "SUBSTRING_INDEX(IFNULL(c.business_hours,''), '-', -1) >= '21:00'"
        : (/早餐|早点/.test(q)
            ? "SUBSTRING_INDEX(IFNULL(c.business_hours,''), '-', 1) <= '07:30'"
            : '0');
    // 点位：名称/位置/标签/营业时间命中，场景词额外按营业时段
    const points = await query(
        `SELECT c.id, c.name, c.type, c.location, c.avg_price, c.cover_object_key,
                (SELECT COUNT(*) FROM station s WHERE s.canteen_id = c.id AND s.status < 2) AS station_count,
                (SELECT SUM(sm.review_count) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                 WHERE sm.subject_type = 0 AND s.canteen_id = c.id) AS review_count,
                (SELECT ROUND(AVG(sm.rating_avg), 2) FROM review_summary sm
                  JOIN dish d ON d.id = sm.subject_id
                  JOIN station s ON s.id = d.station_id
                 WHERE sm.subject_type = 0 AND sm.review_count > 0 AND s.canteen_id = c.id) AS avg_score
         FROM canteen c
         WHERE c.enabled = 1 AND (c.name LIKE ? OR c.location LIKE ? OR c.tags LIKE ? OR c.business_hours LIKE ? OR (${sceneExpr}))
         ORDER BY c.type, c.id LIMIT 8`,
        [kw, kw, kw, kw]
    );
    // 档口：名称 / 品类命中且未下架
    const stations = await query(
        `SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM station s
         JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND (s.name LIKE ? OR s.category LIKE ?) ORDER BY s.id LIMIT 8`,
        [kw, kw]
    );
    // 菜品：菜名 / 口味 / 忌口 / 所属档口与品类 / 点位名命中且在售
    const dishes = await query(
        `SELECT d.id, d.name, d.price, d.price_unit, d.is_estimated, s.id AS station_id,
                s.name AS station_name, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM dish d
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.status = 0 AND (d.name LIKE ? OR d.taste_tags LIKE ? OR d.taboo_tags LIKE ?
               OR s.name LIKE ? OR s.category LIKE ? OR c.name LIKE ?)
         ORDER BY d.id LIMIT 12`,
        [kw, kw, kw, kw, kw, kw]
    );
    return { points, stations, dishes };
}

/**
 * 热搜词：全部取自真实数据（高频菜品 + 高频品类 + 可命中的场景词），数据导入后自动更新
 * @returns {Promise<string[]>} 最多 8 个可直接搜到结果的词
 */
async function hot_keywords() {
    // 「综合」这类兜底品类做热搜词没有信息量，排除
    const GENERIC_CATS = new Set(['综合', '其他', '']);
    const dishRows = await query(
        `SELECT d.name, IFNULL(sm.review_count, 0) AS cnt
         FROM dish d
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         LEFT JOIN review_summary sm ON sm.subject_type = 0 AND sm.subject_id = d.id
         WHERE d.status = 0
         ORDER BY cnt DESC, d.id ASC LIMIT 6`
    );
    const catRows = await query(
        `SELECT s.category AS name, COUNT(*) AS cnt
         FROM station s
         JOIN dish d ON d.station_id = s.id AND d.status = 0
         WHERE s.status < 2 AND s.category <> ''
         GROUP BY s.category ORDER BY cnt DESC, s.category LIMIT 6`
    );
    const sceneRow = await query_one(
        `SELECT
            MAX(SUBSTRING_INDEX(IFNULL(business_hours,''), '-', -1) >= '21:00') AS has_night,
            MAX(SUBSTRING_INDEX(IFNULL(business_hours,''), '-', 1) <= '07:30') AS has_breakfast
         FROM canteen WHERE enabled = 1`
    );
    const scene = [];
    if (Number(sceneRow && sceneRow.has_night) === 1) scene.push('夜宵');
    if (Number(sceneRow && sceneRow.has_breakfast) === 1) scene.push('早餐');
    // 过长的档口全名不适合做词条，截断到 10 字以内再参与热搜
    const dishWords = dishRows.map((r) => r.name).filter((n) => n && n.length <= 10);
    const catWords = catRows.map((r) => r.name).filter((n) => !GENERIC_CATS.has(n));
    return [...new Set([...dishWords.slice(0, 4), ...catWords, ...scene])].slice(0, 8);
}

/**
 * 推荐映射：summary 联查行 → 前端推荐卡片结构（含推荐理由）
 * @param {Object} r - station + review_summary 联查行
 * @param {string} reasonCode - top_score / pref_category / hot_fallback
 * @param {string} reason - 用户可读推荐理由
 * @returns {Object} {subjectType, subjectId, name, subtitle, cover, avgScore, reviewCount, reasonCode, reason}
 */
function map_recommend_row(r, reasonCode, reason) {
    return {
        subjectType: 1,
        subjectId: r.id,
        name: r.name,
        subtitle: `${r.canteen_name} · ${r.category}`,
        cover: r.cover_object_key,
        avgScore: Number(r.rating_avg),
        reviewCount: Number(r.review_count),
        reasonCode,
        reason,
    };
}

/**
 * 首页推荐两块：top 高分口碑（样本 ≥ MIN_SAMPLES 按 rating_avg）/ forYou 为你推荐
 * forYou：登录用户按收藏对象的品类偏好匹配；无收藏或命中不足 3 个时回退全站热度；未登录直接全站热度
 * @param {number|null} userId
 * @returns {Promise<{top: Array, forYou: Array}>}
 */
async function recommendations(userId) {
    // top：档口级评价数达标（MIN_SAMPLES），按均分取前 8
    const topRows = await query(
        `SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
         FROM station s
         JOIN canteen c ON c.id = s.canteen_id
         JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND sm.review_count >= ?
         ORDER BY sm.rating_avg DESC LIMIT 8`,
        [N.MIN_SAMPLES]
    );
    const top = topRows.map((r) => map_recommend_row(
        r, 'top_score',
        `${Number(r.review_count)} 条真实评价，均分 ${Number(r.rating_avg)}`
    ));

    // 偏好品类集合：收藏档口直取 category；收藏菜品经 dish→station 取 category
    let forYou;
    let prefCategories = [];
    if (userId) {
        const favRows = await query(
            `SELECT DISTINCT CASE f.subject_type
                WHEN 1 THEN (SELECT category FROM station WHERE id = f.subject_id)
                WHEN 0 THEN (SELECT s2.category FROM dish d JOIN station s2 ON s2.id = d.station_id WHERE d.id = f.subject_id)
                ELSE NULL END AS category
             FROM favorite f WHERE f.user_id = ?`,
            [userId]
        );
        prefCategories = favRows.map((r) => r.category).filter((c) => c);
    }
    if (prefCategories.length > 0) {
        // 命中偏好品类的在架档口，按均分取前 8
        const placeholders = prefCategories.map(() => '?').join(',');
        const matched = await query(
            `SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND s.category IN (${placeholders}) AND sm.review_count > 0
             ORDER BY sm.rating_avg DESC LIMIT 8`,
            prefCategories
        );
        forYou = matched.length >= 3
            ? matched.map((r) => map_recommend_row(
                r, 'pref_category', `你收藏过「${r.category}」类`
            ))
            : null;
    } else {
        forYou = null;
    }
    if (!forYou) {
        // 回退：全站热度（评价数优先）
        const hotRows = await query(
            `SELECT s.id, s.name, s.category, s.cover_object_key, c.name AS canteen_name, sm.rating_avg, sm.review_count
             FROM station s
             JOIN canteen c ON c.id = s.canteen_id
             JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
             WHERE s.status < 2 AND sm.review_count > 0
             ORDER BY sm.review_count DESC LIMIT 8`
        );
        forYou = hotRows.map((r, index) => map_recommend_row(
            r, 'hot_fallback', `近期人气第 ${index + 1}`
        ));
    }
    return { top, forYou };
}

/* ================= 校园口碑榜（按档口，真实评价聚合） ================= */

/** 榜单周期 → 回看天数（null 为全部历史） */
const RANK_PERIOD_DAYS = { day: 1, week: 7, month: 30, all: null };

/** 榜单维度 → 排序表达式（全部基于 review 表真实聚合，无预置数据） */
const RANK_SORT_EXPR = {
    hot: 'review_count DESC, rating_avg DESC',
    score: 'rating_avg DESC, review_count DESC',
    like: 'like_count DESC, review_count DESC',
};

/**
 * 校园口碑榜（按档口）：统计期间内「已发布」评价的真实聚合（评价数 / 均分 / 点赞数）
 * @param {string} period - day 近 1 天 / week 近 7 天 / all 全部
 * @param {string} dim - hot 人气（评价数）/ score 口碑（均分）/ like 点赞
 * @param {number} limit - 返回条数
 * @returns {Promise<Array<{id, name, category, coverObjectKey, canteenId, canteenName, reviewCount, ratingAvg, likeCount}>>}
 */
async function rankings(period = 'week', dim = 'hot', limit = 10) {
    const days = Object.prototype.hasOwnProperty.call(RANK_PERIOD_DAYS, period) ? RANK_PERIOD_DAYS[period] : 7;
    const where = ['r.subject_type = 1', 'r.status = 0', 's.status < 2', 'c.enabled = 1'];
    const params = [];
    if (days !== null) {
        where.push('r.created_at >= NOW() - INTERVAL ? DAY');
        params.push(days);
    }
    const orderBy = RANK_SORT_EXPR[dim] || RANK_SORT_EXPR.hot;
    const rows = await query(
        `SELECT s.id, s.name, s.category, s.cover_object_key,
                c.id AS canteen_id, c.name AS canteen_name, c.avg_price,
                COUNT(r.id) AS review_count,
                ROUND(AVG(r.overall_score), 2) AS rating_avg,
                SUM(r.like_count) AS like_count
         FROM review r
         JOIN station s ON s.id = r.subject_id
         JOIN canteen c ON c.id = s.canteen_id
         WHERE ${where.join(' AND ')}
         GROUP BY s.id, s.name, s.category, s.cover_object_key, c.id, c.name, c.avg_price
         ORDER BY ${orderBy}, s.id ASC
         LIMIT ?`,
        [...params, Number(limit)]
    );
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        coverObjectKey: r.cover_object_key,
        canteenId: r.canteen_id,
        canteenName: r.canteen_name,
        avgPrice: r.avg_price === null || r.avg_price === undefined ? null : Number(r.avg_price),
        reviewCount: Number(r.review_count),
        ratingAvg: Number(r.rating_avg),
        likeCount: Number(r.like_count),
    }));
}

/* ================= 档口级横向对比（15-差距文档 AC07） ================= */

/**
 * 档口轻量列表（AC07 对比选择器池）：在架档口全量，带所属点位名与聚合摘要
 * @returns {Promise<Array<{id,name,category,status,canteenId,canteenName,ratingAvg,reviewCount}>>}
 */
async function list_stations() {
    const rows = await query(
        `SELECT s.id, s.name, s.category, s.status, s.canteen_id,
                c.name AS canteen_name,
                IFNULL(sm.rating_avg, 0) AS rating_avg, IFNULL(sm.review_count, 0) AS review_count
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.status < 2 AND c.enabled = 1
         ORDER BY s.id`
    );
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        status: Number(r.status),
        canteenId: r.canteen_id,
        canteenName: r.canteen_name,
        ratingAvg: Number(r.rating_avg),
        reviewCount: Number(r.review_count),
    }));
}

/**
 * 档口横向对比（AC07）：按 ids 批量取档口 + 聚合摘要，返回顺序与入参一致
 * 分项均分 dimScores = dim_sums[k] / review_count（两位小数，与点位维度排序同口径）；
 * 维度键为动态集合（校内档口天然含 queue 排队分，外卖档口无），无评价档口 dimScores={}
 * @param {number[]} ids - 2~4 个档口 id（路由层已校验格式与个数）
 * @returns {Promise<Array>}
 */
async function compare_stations(ids) {
    const placeholders = ids.map(() => '?').join(',');
    const rows = await query(
        `SELECT s.id, s.name, s.category, s.status, s.cover_object_key, s.canteen_id,
                c.name AS canteen_name, c.type AS canteen_type,
                sm.rating_avg, sm.review_count, sm.dim_sums
         FROM station s JOIN canteen c ON c.id = s.canteen_id
         LEFT JOIN review_summary sm ON sm.subject_type = 1 AND sm.subject_id = s.id
         WHERE s.id IN (${placeholders}) AND s.status < 2`,
        ids
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    // 任一不存在或已下架 → 404（不部分返回，避免误导对比）
    for (const id of ids) {
        if (!byId.has(id)) throw err.not_found(`档口 ${id} 不存在或已下架`);
    }
    return ids.map((id) => {
        const r = byId.get(id);
        const reviewCount = Number(r.review_count) || 0;
        let dimSums = r.dim_sums;
        if (typeof dimSums === 'string') {
            try { dimSums = JSON.parse(dimSums); } catch { dimSums = {}; }
        }
        const dimScores = {};
        if (reviewCount > 0 && dimSums) {
            for (const [k, v] of Object.entries(dimSums)) {
                dimScores[k] = Number((Number(v) / reviewCount).toFixed(2));
            }
        }
        return {
            id: r.id,
            name: r.name,
            category: r.category,
            status: Number(r.status),
            coverObjectKey: r.cover_object_key || null,
            canteenId: r.canteen_id,
            canteenName: r.canteen_name,
            canteenType: Number(r.canteen_type),
            ratingAvg: Number(r.rating_avg) || 0,
            reviewCount,
            dimScores,
        };
    });
}

module.exports = {
    list_canteens, points_map, canteen_detail, station_detail,
    filter_dishes, dish_detail, list_categories, filter_options, search_all, hot_keywords, recommendations, rankings,
    list_stations, compare_stations,
};
