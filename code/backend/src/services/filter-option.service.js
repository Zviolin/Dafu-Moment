/**
 * 筛选配置服务：筛选分组（filter_group）+ 关键词（filter_option）由后台维护
 * 前台搜索结果页筛选面板按分组配置的顺序 / 名称 / 启用状态渲染，增删改后立即生效
 */
const { query, query_one } = require('../db/pool');
const { err } = require('../utils/api-error');

/** 系统分组：内容由前台固定渲染（点位类型 / 人均 / 评分 / 排序 / 优先），后台只调名称、排序与显隐，不承载关键词 */
const SYSTEM_GROUPS = ['canteen_type', 'price', 'rating', 'sort', 'priority'];

/** 表未建时的兜底分组（全部 7 组，默认顺序：点位 → 人均 → 评分 → 口味 → 忌口 → 排序 → 优先） */
const DEFAULT_GROUPS = [
    { groupKey: 'canteen_type', label: '点位类型', sort: 10, enabled: true },
    { groupKey: 'price', label: '人均价格', sort: 20, enabled: true },
    { groupKey: 'rating', label: '评分', sort: 30, enabled: true },
    { groupKey: 'taste', label: '口味', sort: 40, enabled: true },
    { groupKey: 'taboo', label: '忌口', sort: 50, enabled: true },
    { groupKey: 'sort', label: '排序', sort: 60, enabled: true },
    { groupKey: 'priority', label: '优先', sort: 70, enabled: true },
];
const DEFAULTS = {
    taste: ['偏辣', '清淡', '咸鲜', '香脆', '甜香'],
    taboo: ['清真', '素食', '无香菜', '无葱蒜'],
};

/** 表未建时的兜底常驻档位（人均 / 评分），与 018 迁移的默认数据保持一致 */
const DEFAULT_PRESETS = {
    price: [
        { label: '10元内', lo: 0, hi: 10 },
        { label: '10-20元', lo: 10, hi: 20 },
        { label: '20-30元', lo: 20, hi: 30 },
        { label: '30-50元', lo: 30, hi: 50 },
        { label: '50元以上', lo: 50, hi: null },
    ],
    rating: [
        { label: '4.5分以上', lo: 4.5, hi: null },
        { label: '4.0分以上', lo: 4, hi: null },
        { label: '3.5分以上', lo: 3.5, hi: null },
    ],
};

/* ------------------------- 分组 ------------------------- */

/**
 * 全部分组（含停用），按排序号
 * @returns {Promise<Array<{id,groupKey,label,sort,enabled}>>}
 */
async function all_groups() {
    try {
        const rows = await query('SELECT id, group_key, label, sort, enabled FROM filter_group ORDER BY sort, id');
        if (rows.length) {
            return rows.map((r) => ({
                id: r.id,
                groupKey: r.group_key,
                label: r.label,
                sort: r.sort,
                enabled: Number(r.enabled) === 1,
            }));
        }
    } catch { /* 表未建时走兜底 */ }
    return DEFAULT_GROUPS.map((g) => ({ id: null, ...g }));
}

/**
 * 分组入参规范化
 * @param {Object} input
 */
function normalize_group(input) {
    const groupKey = String(input.groupKey || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,15}$/.test(groupKey)) throw err.invalid('分组标识需为 2-16 位小写字母 / 数字 / 下划线');
    const label = String(input.label || '').trim();
    if (!label) throw err.invalid('分组名称必填');
    if (label.length > 12) throw err.invalid('分组名称不超过 12 字');
    const sort = Number(input.sort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 999) throw err.invalid('排序号需为 0-999 的整数');
    const enabled = input.enabled === undefined ? true : !!input.enabled;
    return { groupKey, label, sort, enabled };
}

/** 后台新增分组 */
async function create_group(input) {
    const { groupKey, label, sort, enabled } = normalize_group(input);
    const dup = await query_one('SELECT id FROM filter_group WHERE group_key = ?', [groupKey]);
    if (dup) throw err.conflict('已存在同名分组标识');
    const r = await query(
        'INSERT INTO filter_group (group_key, label, sort, enabled) VALUES (?, ?, ?, ?)',
        [groupKey, label, sort, enabled ? 1 : 0]
    );
    return { id: r.insertId };
}

/** 后台编辑分组（改标识时同步迁移该组关键词） */
async function update_group(id, input) {
    const row = await query_one('SELECT id, group_key FROM filter_group WHERE id = ?', [id]);
    if (!row) throw err.not_found('分组不存在');
    const { groupKey, label, sort, enabled } = normalize_group(input);
    const dup = await query_one('SELECT id FROM filter_group WHERE group_key = ? AND id <> ?', [groupKey, id]);
    if (dup) throw err.conflict('已存在同名分组标识');
    await query(
        'UPDATE filter_group SET group_key = ?, label = ?, sort = ?, enabled = ? WHERE id = ?',
        [groupKey, label, sort, enabled ? 1 : 0, id]
    );
    if (row.group_key !== groupKey) {
        await query('UPDATE filter_option SET group_key = ? WHERE group_key = ?', [groupKey, row.group_key]);
    }
}

/** 后台删除分组（连同该组关键词一起删除） */
async function delete_group(id) {
    const row = await query_one('SELECT id, group_key FROM filter_group WHERE id = ?', [id]);
    if (!row) throw err.not_found('分组不存在');
    await query('DELETE FROM filter_option WHERE group_key = ?', [row.group_key]);
    await query('DELETE FROM filter_group WHERE id = ?', [id]);
}

/* ------------------------- 关键词 ------------------------- */

/**
 * 后台列表：全部关键词（含停用），按分组 / 排序号展示
 * @returns {Promise<Array<{id,groupKey,groupName,name,sort,enabled}>>}
 */
async function all_options() {
    const groups = await all_groups();
    const name_of = Object.fromEntries(groups.map((g) => [g.groupKey, g.label]));
    const rows = await query('SELECT id, group_key, name, sort, enabled FROM filter_option ORDER BY group_key, sort, id');
    return rows.map((r) => ({
        id: r.id,
        groupKey: r.group_key,
        groupName: name_of[r.group_key] || r.group_key,
        name: r.name,
        sort: r.sort,
        enabled: Number(r.enabled) === 1,
    }));
}

/**
 * 前台筛选配置：启用分组布局 + 关键词组，按分组排序号输出
 * @returns {Promise<{layout:Array<{key,label,sort}>, groups:Array<{key,label,sort,keywords:string[]}>, taste:string[], taboo:string[], presets:object}>}
 */
async function keyword_options() {
    const groups = await all_groups();
    const enabled_groups = groups.filter((g) => g.enabled);
    const out = {
        // 完整分组布局（含系统分组），前台筛选面板左侧顺序 / 名称 / 显隐以此为准
        layout: enabled_groups.map((g) => ({ key: g.groupKey, label: g.label, sort: g.sort })),
        // 关键词分组只包含口味 / 忌口等可扩展分组，系统分组不参与关键词渲染
        groups: enabled_groups
            .filter((g) => !SYSTEM_GROUPS.includes(g.groupKey))
            .map((g) => ({
                key: g.groupKey,
                label: g.label,
                sort: g.sort,
                keywords: [...(DEFAULTS[g.groupKey] || [])],
            })),
        taste: [],
        taboo: [],
        presets: { price: DEFAULT_PRESETS.price, rating: DEFAULT_PRESETS.rating },
    };
    try {
        const rows = await query(
            'SELECT group_key, name FROM filter_option WHERE enabled = 1 ORDER BY sort, id'
        );
        const bucket = {};
        for (const r of rows) {
            if (!bucket[r.group_key]) bucket[r.group_key] = [];
            bucket[r.group_key].push(r.name);
        }
        // 有配置关键词的分组以数据库为准，空组保留兜底值（表未建 / 未灌数据时不至于空面板）
        for (const g of out.groups) {
            if (bucket[g.key] && bucket[g.key].length) g.keywords = bucket[g.key];
        }
    } catch { /* 表未建时全部走兜底 */ }
    for (const g of out.groups) {
        if (g.key === 'taste') out.taste = g.keywords;
        if (g.key === 'taboo') out.taboo = g.keywords;
    }
    // 常驻档位（人均 / 评分）：后台有启用档位时以后台为准，否则走兜底
    const presets = await all_presets();
    const price = presets.filter((p) => p.kind === 'price' && p.enabled);
    const rating = presets.filter((p) => p.kind === 'rating' && p.enabled);
    if (price.length) out.presets.price = price.map((p) => ({ label: p.label, lo: p.lo, hi: p.hi }));
    if (rating.length) out.presets.rating = rating.map((p) => ({ label: p.label, min: p.lo }));
    return out;
}

/* ------------------------- 常驻档位（人均 / 评分） ------------------------- */

/** 档位类型白名单 */
const PRESET_KINDS = ['price', 'rating'];

/**
 * 全部常驻档位（含停用），按类型 / 排序号
 * @returns {Promise<Array<{id,kind,label,lo,hi,sort,enabled}>>}
 */
async function all_presets() {
    try {
        const rows = await query('SELECT id, kind, label, lo, hi, sort, enabled FROM filter_preset ORDER BY kind, sort, id');
        if (rows.length) {
            return rows.map((r) => ({
                id: r.id,
                kind: r.kind,
                label: r.label,
                lo: r.lo == null ? null : Number(r.lo),
                hi: r.hi == null ? null : Number(r.hi),
                sort: r.sort,
                enabled: Number(r.enabled) === 1,
            }));
        }
    } catch { /* 表未建时走兜底 */ }
    return PRESET_KINDS.flatMap((kind) => DEFAULT_PRESETS[kind].map((p, i) => ({
        id: null, kind, label: p.label, lo: p.lo, hi: p.hi, sort: (i + 1) * 10, enabled: true,
    })));
}

/**
 * 档位入参规范化
 * @param {Object} input
 */
function normalize_preset(input) {
    const kind = String(input.kind || '').trim();
    if (!PRESET_KINDS.includes(kind)) throw err.invalid('档位类型仅支持 price（人均）/ rating（评分）');
    const label = String(input.label || '').trim();
    if (!label) throw err.invalid('档位文案必填');
    if (label.length > 20) throw err.invalid('档位文案不超过 20 字');
    const lo = input.lo === '' || input.lo == null ? null : Number(input.lo);
    const hi = input.hi === '' || input.hi == null ? null : Number(input.hi);
    if (lo != null && !Number.isFinite(lo)) throw err.invalid('下限需为数字');
    if (hi != null && !Number.isFinite(hi)) throw err.invalid('上限需为数字');
    if (lo != null && hi != null && lo > hi) throw err.invalid('下限不能大于上限');
    if (kind === 'rating' && lo == null) throw err.invalid('评分档位需填写最低分');
    if (kind === 'rating' && (lo < 0 || lo > 5)) throw err.invalid('评分档位的最低分需在 0-5 之间');
    if (kind === 'price' && lo != null && (lo < 0 || lo > 9999)) throw err.invalid('人均下限需在 0-9999 之间');
    if (kind === 'price' && hi != null && (hi < 0 || hi > 9999)) throw err.invalid('人均上限需在 0-9999 之间');
    const sort = Number(input.sort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 999) throw err.invalid('排序号需为 0-999 的整数');
    const enabled = input.enabled === undefined ? true : !!input.enabled;
    return { kind, label, lo, hi, sort, enabled };
}

/** 后台新增常驻档位 */
async function create_preset(input) {
    const { kind, label, lo, hi, sort, enabled } = normalize_preset(input);
    const dup = await query_one('SELECT id FROM filter_preset WHERE kind = ? AND label = ?', [kind, label]);
    if (dup) throw err.conflict('同类型下已存在同名档位');
    const r = await query(
        'INSERT INTO filter_preset (kind, label, lo, hi, sort, enabled) VALUES (?, ?, ?, ?, ?, ?)',
        [kind, label, lo, hi, sort, enabled ? 1 : 0]
    );
    return { id: r.insertId };
}

/** 后台编辑常驻档位 */
async function update_preset(id, input) {
    const row = await query_one('SELECT id FROM filter_preset WHERE id = ?', [id]);
    if (!row) throw err.not_found('档位不存在');
    const { kind, label, lo, hi, sort, enabled } = normalize_preset(input);
    const dup = await query_one('SELECT id FROM filter_preset WHERE kind = ? AND label = ? AND id <> ?', [kind, label, id]);
    if (dup) throw err.conflict('同类型下已存在同名档位');
    await query(
        'UPDATE filter_preset SET kind = ?, label = ?, lo = ?, hi = ?, sort = ?, enabled = ? WHERE id = ?',
        [kind, label, lo, hi, sort, enabled ? 1 : 0, id]
    );
}

/** 后台删除常驻档位 */
async function delete_preset(id) {
    await query('DELETE FROM filter_preset WHERE id = ?', [id]);
}

/**
 * 关键词入参规范化
 * @param {Object} input
 * @param {string[]} allowed - 可用的分组标识
 */
function normalize(input, allowed) {
    const groupKey = String(input.groupKey || '');
    if (!allowed.includes(groupKey)) throw err.invalid('分组不存在，请先在「筛选分组」中创建');
    const name = String(input.name || '').trim();
    if (!name) throw err.invalid('关键词必填');
    if (name.length > 20) throw err.invalid('关键词不超过 20 字');
    const sort = Number(input.sort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 999) throw err.invalid('排序号需为 0-999 的整数');
    const enabled = input.enabled === undefined ? true : !!input.enabled;
    return { groupKey, name, sort, enabled };
}

/** 后台新增筛选关键词 */
async function create_option(input) {
    const allowed = (await all_groups()).map((g) => g.groupKey);
    const { groupKey, name, sort, enabled } = normalize(input, allowed);
    const dup = await query_one('SELECT id FROM filter_option WHERE group_key = ? AND name = ?', [groupKey, name]);
    if (dup) throw err.conflict('该分组下已存在同名关键词');
    const r = await query(
        'INSERT INTO filter_option (group_key, name, sort, enabled) VALUES (?, ?, ?, ?)',
        [groupKey, name, sort, enabled ? 1 : 0]
    );
    return { id: r.insertId };
}

/** 后台编辑筛选关键词 */
async function update_option(id, input) {
    const row = await query_one('SELECT id FROM filter_option WHERE id = ?', [id]);
    if (!row) throw err.not_found('关键词不存在');
    const allowed = (await all_groups()).map((g) => g.groupKey);
    const { groupKey, name, sort, enabled } = normalize(input, allowed);
    const dup = await query_one(
        'SELECT id FROM filter_option WHERE group_key = ? AND name = ? AND id <> ?', [groupKey, name, id]
    );
    if (dup) throw err.conflict('该分组下已存在同名关键词');
    await query(
        'UPDATE filter_option SET group_key = ?, name = ?, sort = ?, enabled = ? WHERE id = ?',
        [groupKey, name, sort, enabled ? 1 : 0, id]
    );
}

/** 后台删除筛选关键词 */
async function delete_option(id) {
    await query('DELETE FROM filter_option WHERE id = ?', [id]);
}

module.exports = {
    DEFAULT_GROUPS, DEFAULTS, DEFAULT_PRESETS, SYSTEM_GROUPS,
    all_groups, create_group, update_group, delete_group,
    all_options, keyword_options, create_option, update_option, delete_option,
    all_presets, create_preset, update_preset, delete_preset,
};
