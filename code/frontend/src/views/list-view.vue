<template>
    <div ref="page_ref" class="page-wrap list-page">
        <!-- 1. 顶部标题栏：返回 + 居中标题 + 结果数 -->
        <div class="list-toolbar">
            <button type="button" class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>
            </button>
            <b class="page-title">点位与菜品</b>
            <span class="total">{{ display_rows.length }} 个点位</span>
        </div>

        <!-- 2. 筛选区：类型横滑签 + 排序横滑条 + 二级筛选面板（参考社区页的紧凑筛选） -->
        <div class="filter-block">
            <nav class="type-strip" aria-label="点位场景">
                <button
                    v-for="t in TYPE_CHIPS" :key="String(t.value)"
                    class="type-tab" :class="{ on: active_type === t.value }"
                    :aria-pressed="active_type === t.value" @click="set_type(t.value)"
                ><img :src="t.icon" alt="" /><span>{{ t.label }}</span></button>
            </nav>

            <div class="sub-row">
                <div class="sort-strip" aria-label="智能排序">
                    <button
                        v-for="s in sort_options" :key="s.value"
                        class="sort-chip" :class="{ on: active_sort === s.value }"
                        :aria-pressed="active_sort === s.value" @click="set_sort(s.value)"
                    >{{ s.label }}</button>
                </div>
                <button class="filter-btn" :class="{ on: filter_count }" aria-label="打开筛选" @click="panel_open = true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>
                    <span>筛选</span>
                    <i v-if="filter_count" class="fbadge">{{ filter_count }}</i>
                </button>
            </div>
        </div>

        <!-- 二级筛选面板：与搜索页同一套分组（点位类型 / 人均价格 / 口味 / 忌口 / 评分） -->
        <transition name="fp-away">
            <filter-panel
                v-if="panel_open"
                :groups="filter_groups"
                note="筛选项与搜索页一致；口味 / 忌口按点位下的在售菜品匹配"
                @pick="on_pick"
                @range="on_range"
                @reset="reset_filters"
                @close="panel_open = false"
            />
        </transition>

        <!-- 3. 小红书式瀑布流：双列起步，桌面按宽度增列 -->
        <div v-if="loading && !rows_data.length" class="loading-grid" aria-label="正在加载">
            <div v-for="n in 6" :key="n" class="skeleton"></div>
        </div>
        <section v-else-if="display_rows.length" class="feed" aria-label="点位列表">
            <div v-for="(column, ci) in masonry_columns" :key="ci" class="feed-column">
                <article v-for="row in column" :key="row.id" class="p-card" @click="go_row(row)">
                    <div class="p-cover" :class="{ fallback: row.img_fallback }">
                        <img :src="row.img" :alt="row.name" loading="lazy" @error="on_img_error(row)">
                        <span class="p-kind">{{ row.kind_label }}</span>
                        <span v-if="row.station_count" class="p-count">{{ row.station_count }} 个档口</span>
                    </div>
                    <div class="p-body">
                        <b class="p-name">{{ row.name }}</b>
                        <div class="p-meta">
                            <span v-if="row.score" class="score">★ {{ fmt_score(row.score) }}</span>
                            <span v-else class="score muted">暂无评分</span>
                            <span v-if="row.count" class="num">{{ count_text(row.count) }}</span>
                        </div>
                        <div class="p-sub">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B0A18A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>
                            <span>{{ row.sub }}</span>
                            <b v-if="row.price != null && row.price !== ''" class="price">¥{{ row.price }}</b>
                        </div>
                        <div v-if="row.tags.length" class="p-tags">
                            <span v-for="t in row.tags" :key="t">{{ t }}</span>
                        </div>
                    </div>
                </article>
            </div>
        </section>
        <div v-else class="empty-tip">该筛选下暂无内容，换个条件试试</div>

        <div v-if="display_rows.length" class="feed-end">{{ loading ? '加载中…' : '已经到底啦' }}</div>
    </div>
</template>

<script setup>
/**
 * 点位与菜品列表（P03，小红书式布局重构）：
 * - 筛选：场景类型横滑签 + 智能排序横滑条 + 二级筛选面板（点位类型 / 人均价格 / 口味 / 忌口 / 评分，与搜索页同一套分组）
 * - 内容：双列起步的瀑布流卡片（桌面按宽度增列），封面优先走点位实拍，缺省回退场景插画
 * 数据：api_content.canteens({ type, sort }) 带参重查，接口失败或空数据展示空态（不使用页内假数据）
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api_content } from '../api';
import { fmt_score, cover_url, CANTEEN_TYPE_NAME } from '../utils/format';
import FilterPanel from '../components/filter-panel.vue';
import { build_filter_groups, default_keyword_groups, normalize_presets, ALL_TYPE_OPTIONS, SORT_OPTIONS, DEFAULT_PRESETS, PRICE_MIN, PRICE_MAX, RATING_MIN, RATING_MAX } from '../utils/filter-groups';

const route = useRoute();
const router = useRouter();

// 场景 chips：value 对应后端 canteens.type（null = 全部），文案统一取自 CANTEEN_TYPE_NAME
const TYPE_CHIPS = [
    { value: null, label: '全部', icon: '/assets/icons/icon-house.png' },
    { value: 0, label: CANTEEN_TYPE_NAME[0], icon: '/assets/icons/scene-canteen.png' },
    { value: 1, label: CANTEEN_TYPE_NAME[1], icon: '/assets/icons/scene-mall.png' },
    { value: 2, label: CANTEEN_TYPE_NAME[2], icon: '/assets/icons/scene-stall.png' },
    { value: 3, label: CANTEEN_TYPE_NAME[3], icon: '/assets/icons/scene-sichu.png' },
    { value: 4, label: CANTEEN_TYPE_NAME[4], icon: '/assets/icons/scene-waimai.png' },
];
// 点位类型 → 场景素材图（封面缺省时的兜底插画）
const TYPE_IMG = {
    0: '/assets/icons/scene-canteen.png',
    1: '/assets/icons/scene-mall.png',
    2: '/assets/icons/scene-stall.png',
    3: '/assets/icons/scene-waimai.png',
    4: '/assets/icons/scene-waimai.png',
};
// 排序项后缀：同一维度在不同场景下的语义补充（文案主体仍取后台维度名称）
const SORT_SUFFIX = { queue: '（堂食）', delivery: '（外卖）' };

const page_ref = ref(null);
const active_type = ref(route.query.type != null && route.query.type !== '' ? Number(route.query.type) : null);
// 排序维度：后台「排序维度」配置（GET /dimensions）驱动，前台不硬编码关键词
const dims = ref([]);
const active_sort = ref('comprehensive');
// 二级筛选面板：开合 + 已选条件（类型复用顶部横滑签的 active_type）
const panel_open = ref(false);
// 人均价格区间（0-100，默认全区间；由双端滚轮 / 输入框回写）
const price_lo = ref(0);
const price_hi = ref(100);
// 评分区间（0-5 分，默认全区间；由常驻档位 / 双端滚轮 / 输入框回写）
const score_lo = ref(RATING_MIN);
const score_hi = ref(RATING_MAX);
// 口味 / 忌口（后台关键词分组；点位按「有对应标签的在售菜品」命中，由后端过滤）
const keyword_groups = ref(default_keyword_groups());
const keyword_sel = ref(Object.fromEntries(default_keyword_groups().map((g) => [g.key, []])));
// 筛选面板分组布局（后台 filter_group 配置顺序 / 名称 / 显隐；null 时用内置默认顺序）
const layout = ref(null);
// 常驻档位（人均 / 评分）：后台「筛选配置」维护
const presets = ref({ price: DEFAULT_PRESETS.price, rating: DEFAULT_PRESETS.rating });
const rows_data = ref([]);
const loading = ref(false);

// 自适应列数（小红书式瀑布流：最少 2 列、最多 6 列、居中铺满不超宽）
const col_count = ref(2);
let col_ro = null;

/** 排序可选项：综合 + 后台维度（顶部外部横条保持「优先维度」展示，文案取维度名称） */
const sort_options = computed(() => [
    { value: 'comprehensive', label: '综合' },
    ...dims.value.map((d) => ({ value: d.key, label: d.name + (SORT_SUFFIX[d.key] || '') })),
]);
/** 筛选面板「优先」组选项：后台评分维度（与搜索页完全一致） */
const priority_options = computed(() => dims.value.map((d) => ({ value: d.key, label: d.name })));
/** 当前排序值若命中某个维度，则「优先」组视为已选；基础排序只落在「排序」组 */
const priority_value = computed(() => (
    dims.value.some((d) => d.key === active_sort.value) ? active_sort.value : null
));

/** 展示行：按人均区间 / 评分区间逐项过滤（未选 = 全部；口味 / 忌口由后端按菜品标签过滤） */
const display_rows = computed(() => rows_data.value.filter((r) => {
    if (price_lo.value > PRICE_MIN || price_hi.value < PRICE_MAX) {
        const p = Number(r.price);
        if (r.price == null || r.price === '' || Number.isNaN(p)) return false;
        if (p < price_lo.value || p > price_hi.value) return false;
    }
    if (score_lo.value > RATING_MIN || score_hi.value < RATING_MAX) {
        const s = Number(r.score);
        if (r.score == null || r.score === '' || Number.isNaN(s)) return false;
        if (s < score_lo.value || s > score_hi.value) return false;
    }
    return true;
}));

/** 各评分档位可用点位数（仅用于档位胶囊上的数量提示，0 时不显示数量） */
const score_counts = computed(() => {
    const out = {};
    presets.value.rating.forEach((p) => {
        out[p.min] = rows_data.value.filter((r) => Number(r.score) >= Number(p.min)).length;
    });
    return out;
});

/**
 * 二级筛选面板分组（左分类 → 右胶囊）：
 * 与搜索页共用 utils/filter-groups 的同一套构建逻辑，顺序 / 名称以后台配置为准
 */
const filter_groups = computed(() => build_filter_groups({
    layout: layout.value,
    type_options: ALL_TYPE_OPTIONS,
    type_value: active_type.value,
    price_lo: price_lo.value,
    price_hi: price_hi.value,
    price_presets: presets.value.price,
    keyword_groups: keyword_groups.value,
    keyword_values: keyword_sel.value,
    rating_presets: presets.value.rating,
    rating_lo: score_lo.value,
    rating_hi: score_hi.value,
    rating_counts: score_counts.value,
    // 排序（综合 / 最新 / 热门 / 价格）与优先（后台评分维度）两组：两页筛选面板都展示
    sort_options: SORT_OPTIONS,
    sort_value: active_sort.value,
    priority_options: priority_options.value,
    priority_value: priority_value.value,
}));
// 筛选按钮角标：有已选条件的分类个数
const filter_count = computed(() => filter_groups.value.filter((g) => g.picked).length);

/**
 * 筛选面板点选：按分类落到对应筛选状态
 * @param {string} key - 分组 key
 * @param {*} value - 选项值
 */
function on_pick(key, value) {
    if (key === 'canteenType') {
        set_type(value);
    } else if (key === 'sort' || key === 'priority') {
        set_sort(value);
    } else if (keyword_groups.value.some((g) => g.key === key)) {
        const cur = keyword_sel.value[key] || [];
        keyword_sel.value = {
            ...keyword_sel.value,
            [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value],
        };
        load_list();
    }
}

/**
 * 区间型分组（人均 / 评分）：客户端按卡片均价、评分过滤
 * 价格 0 / 100、评分 0 / 5 视作该端不限制
 * @param {string} key
 * @param {number} lo
 * @param {number} hi
 */
function on_range(key, lo, hi) {
    if (key === 'price') {
        price_lo.value = lo;
        price_hi.value = hi;
    } else if (key === 'rating') {
        score_lo.value = lo;
        score_hi.value = hi;
    }
}

/**
 * 重置筛选（类型 / 口味 / 忌口需回源重查，价格与评分为本地筛选）
 */
function reset_filters() {
    price_lo.value = PRICE_MIN;
    price_hi.value = PRICE_MAX;
    score_lo.value = RATING_MIN;
    score_hi.value = RATING_MAX;
    const had_keyword = Object.values(keyword_sel.value).some((v) => v.length);
    keyword_sel.value = Object.fromEntries(keyword_groups.value.map((g) => [g.key, []]));
    // 排序 / 优先：回到综合（与筛选面板「重置」语义一致）
    const had_sort = active_sort.value !== 'comprehensive';
    active_sort.value = 'comprehensive';
    if (active_type.value !== null) {
        active_type.value = null;
        load_list();
    } else if (had_keyword || had_sort) {
        load_list();
    }
}

/** 瀑布流分列：当前最矮一列优先，避免某列被拉得过长 */
const masonry_columns = computed(() => {
    const n = col_count.value;
    const cols = Array.from({ length: n }, () => []);
    const heights = new Array(n).fill(0);
    display_rows.value.forEach((row) => {
        let k = 0;
        for (let i = 1; i < n; i++) {
            if (heights[i] < heights[k]) k = i;
        }
        cols[k].push(row);
        heights[k] += card_weight(row);
    });
    return cols;
});

/**
 * 由内容宽度推算列数：单卡不小于 160px，最多 6 列、最少 2 列（与首页热门菜品同口径）
 * @param {number} w 内容宽度（不含页面左右 padding）
 * @returns {number}
 */
function cols_for_width(w) {
    const gap = w <= 768 ? 9 : 14;
    const min_card = 160;
    if (!w || w < 200) return 2;
    return Math.min(6, Math.max(2, Math.floor((w + gap) / (min_card + gap))));
}

/**
 * 卡片高度权重（相对值，仅用于「填最矮一列」，不参与真实布局）
 * @param {Object} row
 * @returns {number}
 */
function card_weight(row) {
    return (row.img_fallback ? 3.2 : 4.4) + Math.min(row.tags.length, 3) * 0.2;
}

/**
 * 评价数文案：千位以上缩写为 k
 * @param {number} n
 */
function count_text(n) {
    const num = Number(n) || 0;
    return num >= 1000 ? `${(num / 1000).toFixed(1)}k 条` : `${num} 条`;
}

/**
 * 地址精简：去掉「｜营业 …」后缀，卡片只留位置
 * @param {string} s
 * @returns {string}
 */
function clean_location(s) {
    return String(s || '').split('｜')[0].trim();
}

/**
 * 切换场景类型：重置为该场景默认排序并重查
 * @param {number|null} v
 */
function set_type(v) {
    if (active_type.value === v) return;
    active_type.value = v;
    // 场景切换后原排序维度可能不适用，回到「综合」
    active_sort.value = 'comprehensive';
    load_dims();
    load_list();
}

/**
 * 切换排序维度：与社区页一致，点选即生效
 * @param {string} v
 */
function set_sort(v) {
    if (active_sort.value === v) return;
    active_sort.value = v;
    load_list();
}

/**
 * 封面加载失败：回退场景插画，避免破图
 * @param {Object} row
 */
function on_img_error(row) {
    row.img = row.icon;
    row.img_fallback = true;
}

/**
 * 卡片点击 → 点位详情 /canteen/:id
 * @param {{id:number}} row
 */
function go_row(row) {
    router.push(`/canteen/${row.id}`);
}

/** 返回上一页 */
function go_back() {
    router.back();
}

/**
 * 加载列表：接口按 type + sort 带参重查映射为瀑布流卡模型；失败或空数据展示空态
 */
async function load_list() {
    loading.value = true;
    try {
        const params = { sort: active_sort.value };
        if (active_type.value !== null) params.type = active_type.value;
        // 口味 / 忌口：后端按「点位下有对应标签的在售菜品」过滤
        Object.entries(keyword_sel.value).forEach(([k, vals]) => {
            if (Array.isArray(vals) && vals.length) params[k] = vals.join(',');
        });
        const data = await api_content.canteens(params);
        const rows = Array.isArray(data) ? data : (data.list || []);
        rows_data.value = rows.map((c) => {
            const icon = TYPE_IMG[c.type] || '/assets/icons/scene-canteen.png';
            return {
                id: c.id,
                kind_label: CANTEEN_TYPE_NAME[c.type] || '点位',
                name: c.name,
                sub: clean_location(c.location),
                price: c.avg_price,
                score: c.avg_score,
                count: c.review_count || 0,
                tags: (c.tags || []).slice(0, 3),
                station_count: Number(c.station_count) || 0,
                icon,
                img: c.cover_object_key ? cover_url(c.cover_object_key) : icon,
                img_fallback: !c.cover_object_key,
            };
        });
    } catch {
        rows_data.value = [];
    } finally {
        loading.value = false;
    }
}

/** 加载后台筛选配置：口味 / 忌口关键词分组 + 人均 / 评分常驻档位（失败保留内置兜底） */
async function load_filter_config() {
    try {
        const kw = await api_content.filter_keywords();
        if (kw && Array.isArray(kw.groups) && kw.groups.length) {
            keyword_groups.value = kw.groups
                .filter((g) => g.enabled !== false && Array.isArray(g.keywords) && g.keywords.length)
                .map((g) => ({ key: String(g.key), label: String(g.label || g.key), keywords: g.keywords.map(String) }));
            keyword_sel.value = Object.fromEntries(keyword_groups.value.map((g) => [g.key, keyword_sel.value[g.key] || []]));
        }
        if (kw && kw.presets) presets.value = normalize_presets(kw.presets);
        // 分组布局（顺序 / 名称 / 显隐）：后台 filter_group 配置，两页共用
        if (kw && Array.isArray(kw.layout)) layout.value = kw.layout;
    } catch { /* 接口不可用时保留内置关键词与档位 */ }
}

/** 加载后台「排序维度」：不按点位类型过滤，两页筛选面板的「优先」选项完全一致；仅有真实评分数据的才展示 */
async function load_dims() {
    try {
        dims.value = (await api_content.dimensions(undefined, true)) || [];
    } catch { dims.value = []; }
    // 当前排序值失效（既不是基础排序也不是已配置维度）时回到综合
    const ok = SORT_OPTIONS.some((s) => s.value === active_sort.value)
        || dims.value.some((d) => d.key === active_sort.value);
    if (!ok) active_sort.value = 'comprehensive';
}

onMounted(async () => {
    await load_filter_config();
    await load_dims();
    await load_list();
    col_count.value = cols_for_width((window.innerWidth || 1280) - 32);
    if (page_ref.value && typeof ResizeObserver !== 'undefined') {
        col_ro = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect?.width || 0;
            if (w <= 0) return;
            const next = cols_for_width(w);
            if (next !== col_count.value) col_count.value = next;
        });
        col_ro.observe(page_ref.value);
    }
});

onBeforeUnmount(() => {
    if (col_ro) { col_ro.disconnect(); col_ro = null; }
});
</script>

<style scoped>
/* ===== 顶部标题栏（社区页同款居中标题） ===== */
.list-page { --accent: var(--brand); }
.list-toolbar {
    position: relative;
    height: 50px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.list-toolbar > .icircle {
    position: absolute;
    left: 0;
    top: 50%;
    transform: translateY(-50%);
}
.page-title { font-size: var(--text-base); font-weight: 800; letter-spacing: .5px; color: var(--ink); }
.total { position: absolute; right: 2px; font-size: var(--text-xs); color: var(--ink-2); }

/* ===== 筛选区：横滑类型签 + 横滑排序条 + 筛选按钮 ===== */
.filter-block { display: flex; flex-direction: column; gap: var(--sp-2); }
.type-strip {
    display: flex;
    gap: var(--sp-2);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    padding: var(--sp-hair) 0;
    -webkit-overflow-scrolling: touch;
}
.type-strip::-webkit-scrollbar { display: none; }
.type-tab {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    height: var(--control-height-sm);
    padding: 0 var(--sp-3);
    border: 1px solid transparent;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--ink-2);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.type-tab img { width: var(--icon-sm); height: var(--icon-sm); object-fit: contain; }
.type-tab.on {
    background: var(--brand);
    border-color: var(--brand);
    color: var(--paper);
    box-shadow: 0 4px 12px rgba(201, 138, 30, .24);
}

.sub-row { display: flex; align-items: center; gap: var(--sp-2); }
.sort-strip {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: var(--sp-2);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    padding: var(--sp-hair) 0;
    -webkit-overflow-scrolling: touch;
}
.sort-strip::-webkit-scrollbar { display: none; }
.sort-chip {
    flex: 0 0 auto;
    height: var(--control-height-xs);
    padding: 0 var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--paper);
    color: var(--ink-2);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.sort-chip.on { background: var(--brand-light); border-color: #E4C58A; color: var(--brand-dark); }
.filter-btn {
    flex: 0 0 auto;
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    height: var(--control-height-xs);
    padding: 0 var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--paper);
    color: var(--ink-3);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
}
.filter-btn.on { border-color: var(--brand); background: var(--brand-light); color: var(--brand-dark); }
/* 已选条件个数角标 */
.fbadge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 14px;
    height: 14px;
    padding: 0 var(--sp-1);
    border-radius: var(--radius-pill);
    background: var(--brand);
    color: var(--paper);
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 800;
    line-height: 1;
}

/* ===== 瀑布流卡片（小红书式） ===== */
.feed { display: flex; gap: var(--sp-3); align-items: flex-start; margin-top: var(--sp-4); }
.feed-column { flex: 1 1 0; min-width: 0; }
.p-card {
    margin-bottom: var(--sp-3);
    background: var(--paper);
    border-radius: var(--radius-12);
    overflow: hidden;
    cursor: pointer;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.p-card:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(140, 110, 60, .1); }
.p-cover { position: relative; background: var(--line); }
.p-cover img { display: block; width: 100%; height: auto; max-height: 340px; object-fit: cover; }
.p-cover.fallback { aspect-ratio: 4 / 3; background: linear-gradient(135deg, #FDF6E6, #F6E9CB); }
.p-cover.fallback img { width: 100%; height: 100%; object-fit: contain; padding: var(--sp-5); }
.p-kind {
    position: absolute;
    left: 8px;
    top: 8px;
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
    background: rgba(58, 46, 26, .66);
    color: var(--paper);
    font-size: var(--text-xs);
    font-weight: 700;
}
.p-count {
    position: absolute;
    right: 8px;
    bottom: 8px;
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
    background: rgba(255, 253, 245, .88);
    color: var(--ink-3);
    font-size: var(--text-xs);
    font-weight: 700;
}
.p-body { padding: var(--sp-3) var(--sp-3) var(--sp-3); }
.p-name {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-sm);
    color: var(--ink);
    overflow-wrap: anywhere;
}
.p-meta { display: flex; align-items: baseline; gap: var(--sp-2); margin-top: var(--sp-2); flex-wrap: wrap; }
.score { color: var(--star); font-size: var(--text-xs); font-weight: 800; }
.score.muted { color: var(--ink-2); font-size: var(--text-xs); font-weight: 500; }
.num { color: var(--ink-2); font-size: var(--text-xs); }
.p-sub { display: flex; align-items: center; gap: var(--sp-1); margin-top: var(--sp-2); min-width: 0; color: var(--ink-2); font-size: var(--text-xs); }
.p-sub span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p-sub svg { flex-shrink: 0; }
.price { flex: 0 0 auto; color: var(--brand-dark); font-size: var(--text-xs); font-weight: 800; }
.p-tags { display: flex; flex-wrap: wrap; gap: var(--sp-1); margin-top: var(--sp-2); }
.p-tags span { padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-6); background: var(--brand-light); color: var(--ink-3); font-size: var(--text-xs); font-weight: 600; }

/* 骨架 / 空态 / 结束提示 */
.loading-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--sp-3); margin-top: var(--sp-4); }
.skeleton {
    height: 220px;
    border-radius: var(--radius-12);
    background: linear-gradient(100deg, #F3EAD4 30%, #FAF3E1 50%, #F3EAD4 70%);
    background-size: 200% 100%;
    animation: shimmer 1.2s infinite;
}
@keyframes shimmer { to { background-position: -200% 0; } }
.empty-tip { text-align: center; color: var(--ink-2); font-size: var(--text-sm); padding: var(--space-56) 0; }
.feed-end { padding: var(--sp-4) 0 var(--sp-1); text-align: center; color: var(--ink-2); font-size: var(--text-xs); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    .list-page { padding-top: var(--sp-3); }
    .feed { gap: var(--sp-4); margin-top: var(--sp-4); }
    .p-card { margin-bottom: var(--sp-4); border-radius: var(--radius-16); }
    .p-cover img { max-height: 360px; }
    .p-body { padding: var(--sp-3) var(--sp-3) var(--sp-4); }
    .p-name { font-size: var(--text-sm); }
    .loading-grid { gap: var(--sp-4); }
}
</style>
