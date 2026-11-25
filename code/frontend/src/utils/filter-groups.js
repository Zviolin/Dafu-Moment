/**
 * 筛选面板分组的公共构建器
 * 搜索页（菜品）与点位页（点位）共用同一套分组结构，避免两处各写一份重复逻辑。
 * 分组名称 / 顺序 / 显隐由后台 filter_group 配置（layout）驱动，
 * 默认顺序：点位类型 → 人均价格 → 评分 → 口味 → 忌口
 * 说明：人均价格与评分都支持「常驻档位一键选 + 双端滚轮 / 输入自定义区间」。
 */
import { CANTEEN_TYPE_NAME } from './format';

export const PRICE_MIN = 0;
export const PRICE_MAX = 100;
export const RATING_MIN = 0;
export const RATING_MAX = 5;
export const RATING_STEP = 0.1;

/** 全部点位类型选项（两页统一展示全部类型，不带数量，保证筛选内容完全一致） */
export const ALL_TYPE_OPTIONS = Object.keys(CANTEEN_TYPE_NAME).map((k) => ({
    value: Number(k),
    label: CANTEEN_TYPE_NAME[k],
}));

/**
 * 基础排序项（最新 / 热门 / 价格），搜索页顶部排序条与两页筛选面板共用
 */
export const SORT_OPTIONS = [
    { value: 'comprehensive', label: '综合' },
    { value: 'new', label: '最新' },
    { value: 'hot', label: '热门' },
    { value: 'priceAsc', label: '价格↑' },
    { value: 'priceDesc', label: '价格↓' },
];

/**
 * 后台未下发布局时的默认分组顺序（与后端 DEFAULT_GROUPS 一致）
 * @returns {Array<{key:string,label:string}>}
 */
export function default_layout() {
    return [
        { key: 'canteen_type', label: '点位类型' },
        { key: 'price', label: '人均价格' },
        { key: 'rating', label: '评分' },
        { key: 'taste', label: '口味' },
        { key: 'taboo', label: '忌口' },
        { key: 'sort', label: '排序' },
        { key: 'priority', label: '优先' },
    ];
}

/** 后台布局 key → 面板内部 key（点位类型的两种写法统一） */
const LAYOUT_ALIAS = { canteen_type: 'canteenType' };
const layout_key = (k) => LAYOUT_ALIAS[k] || k;

/**
 * 按后台布局排序 / 改名 / 过滤分组
 * @param {Array<object>} groups - 已构建的分组
 * @param {Array<{key:string,label:string}>|null} layout - 后台下发的布局；null 时用默认顺序
 * @returns {Array<object>}
 */
function apply_layout(groups, layout) {
    const lay = Array.isArray(layout) ? layout : default_layout();
    const order = new Map();
    lay.forEach((g, i) => order.set(layout_key(String(g.key)), { i, label: g.label }));
    return groups
        .filter((g) => order.has(g.key))
        .map((g) => ({ ...g, label: order.get(g.key).label || g.label }))
        .sort((a, b) => order.get(a.key).i - order.get(b.key).i);
}

/** 接口未返回档位时的兜底（与后端 018 迁移的默认值一致） */
export const DEFAULT_PRESETS = {
    price: [
        { label: '10元内', lo: 0, hi: 10 },
        { label: '10-20元', lo: 10, hi: 20 },
        { label: '20-30元', lo: 20, hi: 30 },
        { label: '30-50元', lo: 30, hi: 50 },
        { label: '50元以上', lo: 50, hi: null },
    ],
    rating: [
        { label: '4.5分以上', min: 4.5 },
        { label: '4.0分以上', min: 4.0 },
        { label: '3.5分以上', min: 3.5 },
    ],
};

/**
 * 接口返回的常驻档位 → 面板消费结构（评分用 min；人均用 lo/hi）
 * 接口缺字段时整类回落到内置默认档位，保证面板始终可点选。
 * @param {object} p - /filters/keywords 的 presets
 * @returns {{price:Array, rating:Array}}
 */
export function normalize_presets(p) {
    const out = { price: DEFAULT_PRESETS.price, rating: DEFAULT_PRESETS.rating };
    if (!p) return out;
    if (Array.isArray(p.price) && p.price.length) {
        out.price = p.price.map((x) => ({
            label: String(x.label),
            lo: x.lo == null ? null : Number(x.lo),
            hi: x.hi == null ? null : Number(x.hi),
        }));
    }
    if (Array.isArray(p.rating) && p.rating.length) {
        out.rating = p.rating.map((x) => ({ label: String(x.label), min: Number(x.min) }));
    }
    return out;
}

/**
 * 关键词分组兜底（后台 filter_group / filter_option 不可用时）
 * @returns {Array<{key:string,label:string,keywords:string[]}>}
 */
export function default_keyword_groups() {
    return [
        { key: 'taste', label: '口味', keywords: ['偏辣', '清淡', '咸鲜', '香脆', '甜香'] },
        { key: 'taboo', label: '忌口', keywords: ['清真', '素食', '无香菜', '无葱蒜'] },
    ];
}

/**
 * 构建统一筛选分组
 * @param {object} o
 * @param {Array<{key:string,label:string}>|null} [o.layout] 后台分组布局（顺序 / 名称 / 显隐）
 * @param {Array<{value:*,label:string}>} [o.type_options] 点位类型选项（不含「不限」）
 * @param {*} [o.type_value] 当前点位类型
 * @param {number} [o.price_lo] 人均下限
 * @param {number} [o.price_hi] 人均上限
 * @param {Array<{label:string,lo:number,hi:number|null}>} [o.price_presets] 人均常驻档位（后台配置）
 * @param {Array<{key:string,label:string,keywords:string[]}>} [o.keyword_groups] 口味 / 忌口分组
 * @param {Object<string,string[]>} [o.keyword_values] 各关键词分组已选值
 * @param {Array<{label:string,min:number}>} [o.rating_presets] 评分常驻档位（后台配置，按最低分起算）
 * @param {number} [o.rating_lo] 评分下限（0 = 不限）
 * @param {number} [o.rating_hi] 评分上限（5 = 不限）
 * @param {Object<number,number>} [o.rating_counts] 各评分档位可用数量
 * @param {Array<{value:string,label:string}>} [o.sort_options] 排序项（综合 / 最新 / 热门 / 价格）
 * @param {string} [o.sort_value] 当前排序值
 * @param {Array<{value:string,label:string}>} [o.priority_options] 优先维度项（口味 / 份量 / 价格实惠等）
 * @param {string|null} [o.priority_value] 当前优先维度值
 * @returns {Array<object>} 分组数组，直接喂给 filter-panel
 */
export function build_filter_groups(o = {}) {
    const {
        layout = null,
        type_options = [],
        type_value = null,
        price_lo = PRICE_MIN,
        price_hi = PRICE_MAX,
        price_presets = [],
        keyword_groups = [],
        keyword_values = {},
        rating_presets = [],
        rating_lo = RATING_MIN,
        rating_hi = RATING_MAX,
        rating_counts = {},
        sort_options = [],
        sort_value = 'comprehensive',
        priority_options = [],
        priority_value = null,
    } = o;

    const groups = [];

    if (type_options.length) {
        groups.push({
            key: 'canteenType',
            label: '点位类型',
            picked: type_value !== null,
            options: [
                { value: null, label: '不限', on: type_value === null },
                ...type_options.map((t) => ({ value: t.value, label: t.label, on: type_value === t.value })),
            ],
        });
    }

    groups.push({
        key: 'price',
        label: '人均价格',
        type: 'range',
        min: PRICE_MIN,
        max: PRICE_MAX,
        step: 1,
        unit: '元',
        lo: price_lo,
        hi: price_hi,
        presets: price_presets,
        picked: price_lo > PRICE_MIN || price_hi < PRICE_MAX,
        hint: '可直接选常用档位，或拖动两端滚轮 / 输入最低、最高价（0-100 元）',
    });

    keyword_groups.forEach((g) => {
        const picked_vals = keyword_values[g.key] || [];
        groups.push({
            key: g.key,
            label: g.label,
            picked: picked_vals.length > 0,
            hint: '可多选',
            options: (g.keywords || []).map((kw) => ({
                value: kw,
                label: kw,
                on: picked_vals.includes(kw),
            })),
        });
    });

    // 评分：与人均一致，常驻档位（后台配置）+ 双端滚轮 / 输入自定义区间（0-5 分）
    const rating_chips = [
        { label: '不限', lo: RATING_MIN, hi: RATING_MAX },
        ...rating_presets.map((p) => {
            const n = Number(rating_counts[Number(p.min)]);
            return {
                label: n > 0 ? `${p.label} ${n}` : p.label,
                lo: Number(p.min),
                hi: RATING_MAX,
            };
        }),
    ];
    groups.push({
        key: 'rating',
        label: '评分',
        type: 'range',
        min: RATING_MIN,
        max: RATING_MAX,
        step: RATING_STEP,
        unit: '分',
        lo: rating_lo,
        hi: rating_hi,
        presets: rating_chips,
        picked: Number(rating_lo) > RATING_MIN || Number(rating_hi) < RATING_MAX,
        hint: '可直接选常用档位，或拖动两端滚轮 / 输入最低、最高分（0-5 分）',
    });

    // 排序：基础排序（综合 / 最新 / 热门 / 价格），两页筛选面板都展示
    if (sort_options.length) {
        groups.push({
            key: 'sort',
            label: '排序',
            picked: !!sort_value && sort_value !== 'comprehensive',
            options: sort_options.map((s) => ({ value: s.value, label: s.label, on: sort_value === s.value })),
        });
    }

    // 优先：后台「排序维度」配置的评分维度（口味 / 份量 / 价格实惠 / 排队 / 配送 / 包装）
    if (priority_options.length) {
        groups.push({
            key: 'priority',
            label: '优先',
            picked: !!priority_value,
            options: priority_options.map((d) => ({ value: d.value, label: d.label, on: priority_value === d.value })),
            hint: '按所选评分维度综合优先展示',
        });
    }

    // 顺序 / 名称 / 显隐统一以后台布局为准（未下发时用默认顺序）
    return apply_layout(groups, layout);
}
