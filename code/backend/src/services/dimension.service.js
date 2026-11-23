/**
 * 评分维度配置服务（03 §2.7/§2.13）：维度读取 + 适用性校验 + 加权总分计算
 * 维度集合由 review_dimension 配置表驱动，前端按点位类型动态渲染表单
 */
const config = require('../config');
const { query, query_one } = require('../db/pool');
const { err } = require('../utils/api-error');

// 维度配置内存缓存（60s，配置变更低频）
let cache = null;

/** 维度 key 规范：小写字母开头，仅字母/数字/下划线（后台新增排序维度时校验） */
const KEY_RE = /^[a-z][a-z0-9_]{0,29}$/;

/** 清空维度缓存（后台增删改后立即生效，避免 60s 内读旧配置） */
function clear_cache() {
    cache = null;
}

/**
 * 读取全部维度配置（带缓存）
 * @returns {Promise<Array<{id,key,name,applicableTypes:number[],weight,sort}>>}
 */
async function all_dimensions() {
    if (cache && Date.now() - cache.at < config.numbers.DIM_CACHE_TTL_MS) return cache.rows;
    const rows = await query(
        `SELECT id, dimension_key, dimension_name, applicable_types, weight, sort
         FROM review_dimension ORDER BY sort, id`
    );
    const dims = rows.map((r) => ({
        id: r.id,
        key: r.dimension_key,
        name: r.dimension_name,
        applicableTypes: typeof r.applicable_types === 'string'
            ? JSON.parse(r.applicable_types)
            : (r.applicable_types || []),
        weight: Number(r.weight),
        sort: r.sort,
    }));
    cache = { rows: dims, at: Date.now() };
    return dims;
}

/**
 * 按点位类型取适用维度（有序，表单渲染用）
 * @param {number} canteenType - 0 校内食堂 / 1 永嘉天地 / 2 学生街 / 3 周边其他 / 4 外卖
 */
async function dims_for_type(canteenType) {
    const dims = await all_dimensions();
    return dims.filter((d) => (d.applicableTypes || []).includes(Number(canteenType)));
}

/**
 * 只保留评价数据里真实存在的维度（点位列表排序条用）
 * 规则：review_summary.dim_sums 中该维度求和 > 0 才展示，避免后台配了但无人评过的维度出现在排序条
 * @param {Array<{key:string}>} dims
 * @returns {Promise<Array>}
 */
async function dims_with_data(dims) {
    if (!dims.length) return [];
    const keys = dims.map((d) => d.key).filter((k) => KEY_RE.test(k));
    if (!keys.length) return [];
    try {
        const cols = keys.map((k) =>
            `SUM(COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(dim_sums, '$.${k}')) AS DECIMAL(12,2)), 0)) AS \`${k}\``
        ).join(', ');
        const row = await query_one(`SELECT ${cols} FROM review_summary`);
        return dims.filter((d) => keys.includes(d.key) && Number(row[d.key] || 0) > 0);
    } catch {
        return dims;
    }
}

/**
 * 适用类型 / 权重 / 排序号规范化（后台新增与编辑共用）
 * @param {Object} input
 * @returns {{types: number[], weight: number, sort: number, name: string}}
 */
function normalize_config(input) {
    const name = String(input.name || '').trim();
    if (!name) throw err.invalid('维度名称必填');
    if (name.length > 20) throw err.invalid('维度名称不超过 20 字');
    const types = Array.isArray(input.applicableTypes)
        ? [...new Set(input.applicableTypes.map(Number).filter((t) => [0, 1, 2, 3, 4].includes(t)))]
        : [];
    if (!types.length) throw err.invalid('至少选择一个适用点位类型');
    const weight = Number(input.weight);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 10) throw err.invalid('权重需为 0-10 之间的数字');
    const sort = Number(input.sort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 999) throw err.invalid('排序号需为 0-999 的整数');
    return { name, types, weight, sort };
}

/**
 * 后台新增排序维度（review_dimension）：key 用于排序参数与 dim_sums 聚合，创建后不可改
 * @param {Object} input - {key, name, applicableTypes[], weight, sort}
 * @returns {Promise<{id:number}>}
 */
async function create_dimension(input) {
    const key = String(input.key || '').trim();
    if (!KEY_RE.test(key)) throw err.invalid('维度 key 需小写字母开头，仅字母/数字/下划线');
    const dup = await query_one('SELECT id FROM review_dimension WHERE dimension_key = ?', [key]);
    if (dup) throw err.conflict('该维度 key 已存在');
    const { name, types, weight, sort } = normalize_config(input);
    const r = await query(
        'INSERT INTO review_dimension (dimension_key, dimension_name, applicable_types, weight, sort) VALUES (?, ?, ?, ?, ?)',
        [key, name, JSON.stringify(types), weight, sort]
    );
    clear_cache();
    return { id: r.insertId };
}

/**
 * 后台编辑排序维度（key 不可改，避免与已有 dim_sums 数据脱钩）
 * @param {number} id
 * @param {Object} input - {name, applicableTypes[], weight, sort}
 */
async function update_dimension(id, input) {
    const row = await query_one('SELECT id FROM review_dimension WHERE id = ?', [id]);
    if (!row) throw err.not_found('维度不存在');
    const { name, types, weight, sort } = normalize_config(input);
    await query(
        'UPDATE review_dimension SET dimension_name = ?, applicable_types = ?, weight = ?, sort = ? WHERE id = ?',
        [name, JSON.stringify(types), weight, sort, id]
    );
    clear_cache();
}

/** 后台删除排序维度（历史 dim_sums 数据保留，仅不再参与评分与排序） */
async function delete_dimension(id) {
    await query('DELETE FROM review_dimension WHERE id = ?', [id]);
    clear_cache();
}

/**
 * 校验分项得分并计算加权总分
 * 规则：提交的维度键集合必须与该点位类型的适用维度完全一致（必填齐 + 禁填拒）
 *       overall = Σ(score×weight)/Σweight，四舍五入到 0.1，clamp 1.0-5.0
 * @param {number} canteenType
 * @param {Object} inputScores - 如 {taste:5, portion:4}
 * @returns {Promise<{overall:number, dimensionScores:Object}>}
 */
async function validate_and_score(canteenType, inputScores) {
    const dims = await dims_for_type(canteenType);
    if (dims.length === 0) throw err.invalid('该点位类型未配置评分维度');
    const input = inputScores && typeof inputScores === 'object' ? inputScores : {};
    const scores = {};
    let sumW = 0;
    let sumSW = 0;
    for (const d of dims) {
        const v = Number(input[d.key]);
        if (!Number.isInteger(v) || v < 1 || v > 5) {
            throw err.invalid(`分项「${d.name}」需为 1-5 的整数`);
        }
        scores[d.key] = v;
        sumW += d.weight;
        sumSW += v * d.weight;
    }
    // 禁填维度校验：提交了不适用的键直接拒绝
    const all = await all_dimensions();
    const allowedKeys = new Set(dims.map((d) => d.key));
    for (const k of Object.keys(input)) {
        if (!allowedKeys.has(k) && all.some((d) => d.key === k)) {
            const banned = all.find((d) => d.key === k);
            throw err.invalid(`分项「${banned.name}」不适用于该点位类型`);
        }
    }
    const overall = Math.min(5, Math.max(1, Number((sumSW / sumW).toFixed(1))));
    return { overall, dimensionScores: scores };
}

module.exports = {
    all_dimensions, dims_for_type, dims_with_data, validate_and_score,
    create_dimension, update_dimension, delete_dimension, clear_cache,
};
