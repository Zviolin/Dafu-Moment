<template>
    <div class="search-page" :class="in_state_a ? 'map-mode' : 'list-mode'" :style="page_style">
        <!-- ============ 状态 A：满屏地图（对齐美团地图：浮层搜索 + 标签 + 气泡标记 + 底部推荐抽屉） ============ -->
        <template v-if="in_state_a">
            <!-- 地图铺满整页（进页面立刻可见，不再多一次跳转）；底图不可用时回退静态导览图 -->
            <div class="map-stage">
                <tile-map
                    v-if="!map_failed"
                    ref="map_ref"
                    :lat="MAP_CENTER.lat"
                    :lng="MAP_CENTER.lng"
                    :zoom="16"
                    :markers="area_pins"
                    @marker-click="open_canteen"
                    @ready="fit_map"
                    @resize="fit_map"
                    @fail="map_failed = true"
                >
                    <template #marker="{ m }">
                        <div class="bub" :class="{ dim: !Number(m.avg_score) }">
                            <b>{{ Number(m.avg_score) ? `${fmt_score(m.avg_score)}分` : '暂无评分' }}</b>
                            <span>{{ m.short || m.name }}</span>
                        </div>
                    </template>
                </tile-map>
                <img v-else src="/assets/bg/ai-map.jpg" alt="校园美食地图" class="map-fallback">
                <div class="map-brand">底图 © 高德地图 · 校园美食地图</div>

                <!-- 右侧竖排快捷入口；抽屉拉高时让位给列表 -->
                <div v-show="sheet_level <= 1" class="side-fabs">
                    <button class="fab" title="收藏" @click="$router.push('/collection')">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.8 1-5.8L3.5 9.8l5.9-.9z"/></svg>
                        <span>收藏</span>
                    </button>
                </div>

                <!-- 回到校区中心 -->
                <button v-show="sheet_level <= 1" class="locate-btn" title="回到校区中心" @click="recenter">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="6.2"/><path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3"/></svg>
                </button>
            </div>

            <!-- 顶部浮层：胶囊搜索框 + 区域标签 -->
            <div class="float-top">
                <!-- 统一搜索：点击调起全站搜索弹窗，不再在页面内单独输入 -->
                <div class="pill-search" @click="open_search">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B0A18A" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                    <span class="pill-ph">{{ f.q || '搜索菜品、食堂、档口、同学' }}</span>
                </div>
                <div class="pill-chips">
                    <span v-for="a in AREAS" :key="a.key" class="pill-chip" :class="{ on: area === a.key }" @click="set_area(a.key)">{{ a.label }}</span>
                </div>
            </div>

            <!-- 底部抽屉：附近推荐（按住横条 / 标题栏上下拖，松手吸附到 46% · 72% · 92% 三档；轻点横条也能开合） -->
            <div class="sheet" :class="{ dragging: sheet_dragging }" ref="sheet_el">
                <div class="sheet-bar" @pointerdown="sheet_grab"><i></i></div>
                <div class="sheet-head" @pointerdown="sheet_grab">
                    <b>附近推荐</b>
                    <span class="sheet-more" @click.stop="set_sheet(2)">全部 ›</span>
                </div>
                <div class="sheet-list">
                    <div v-for="c in rec_list" :key="c.id" class="poi" @click="$router.push(`/canteen/${c.id}`)">
                        <img v-if="c.cover_object_key" class="poi-thumb" :src="cover_url(c.cover_object_key)" alt="" loading="lazy">
                        <div v-else class="poi-thumb img-fallback">{{ c.name.slice(0, 1) }}</div>
                        <div class="poi-main">
                            <div class="poi-name">{{ c.name }}</div>
                            <div class="poi-rate">
                                <span v-if="Number(c.avg_score)" class="poi-stars"><i v-for="n in 5" :key="n" :class="{ on: n <= stars_of(c) }">★</i></span>
                                <b v-if="Number(c.avg_score)" class="poi-score">{{ fmt_score(c.avg_score) }}</b>
                                <span v-else class="poi-none">暂无评分</span>
                                <span v-if="station_of(c)" class="poi-dim">{{ station_of(c) }} 档口</span>
                            </div>
                            <div class="poi-loc"><span class="poi-type">{{ CANTEEN_TYPE_NAME[c.type] ?? '点位' }}</span>{{ c.location }}</div>
                        </div>
                        <div class="poi-dist">{{ dist_text(c) }}</div>
                    </div>
                    <div v-if="!rec_list.length" class="poi-empty">该区域暂无点位</div>
                </div>
            </div>
        </template>

        <!-- ============ 状态 B：搜索结果列表态 ============ -->
        <template v-else>
            <!-- 统一搜索：点击搜索条调起全站弹窗（预填当前词），不再在页面内单独输入 -->
            <div class="search-top fade-up">
                <div class="search-input" @click="open_search">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B0A18A" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                    <span class="search-ph">{{ f.q || '搜菜品、食堂、档口、同学' }}</span>
                    <el-icon v-if="f.q" class="clear-ico" :size="16" @click.stop="clear_kw"><Close /></el-icon>
                </div>
                <button class="sqbtn" @click="open_search">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFDF5" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                </button>
            </div>
            <div v-if="f.category" class="cat-tag fade-up">
                品类：{{ f.category }}
                <el-icon class="cat-close" :size="16" @click="clear_category"><Close /></el-icon>
            </div>

            <!-- 结果类型切换（参考图2：全部 / 商户 / 团购… 的一行）：默认综合混排，也可只看某一类 -->
            <div class="type-tabs fade-up" role="tablist" aria-label="结果类型">
                <button
                    v-for="t in RESULT_TABS" :key="t.value"
                    class="type-tab" :class="{ on: f.resultType === t.value }"
                    role="tab" :aria-selected="f.resultType === t.value"
                    @click="set_result_type(t.value)"
                >{{ t.label }}</button>
            </div>

            <!-- 排序 tabs + 筛选展开开关（筛选面板为二级结构：左分类 + 右胶囊） -->
            <div class="tool-row fade-up">
                <div class="sort-tabs">
                    <span v-for="s in sorts" :key="s.key" class="sort-tab" :class="{ on: f.sort === s.key }" @click="set_sort(s.key)">{{ s.name }}</span>
                </div>
                <span class="filter-toggle" :class="{ on: filter_open || filter_count }" @click="filter_open = !filter_open">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>
                    筛选<i v-if="filter_count" class="f-badge">{{ filter_count }}</i>
                </span>
            </div>

            <!-- 二级筛选面板：点位类型 / 品类 / 人均（常驻档位 + 双端滚轮）/ 口味 / 忌口 / 评分（含推荐） -->
            <transition name="fp-away">
                <filter-panel
                    v-if="filter_open"
                    :groups="filter_groups"
                    note="筛选项按当前在售菜品自动生成；口味与忌口关键词由后台配置"
                    @pick="on_pick"
                    @range="on_range"
                    @reset="reset_filters"
                    @close="filter_open = false"
                />
            </transition>

            <!-- 结果网格：综合=点位/档口/菜品混排（同一套卡片样式），也可按类型单独查看 -->
            <div class="result-grid fade-up">
                <template v-for="it in visible_entries" :key="`${it.kind}-${it.id}`">
                    <dish-card v-if="it.kind === 'dish'" :dish="it.data" />
                    <article v-else-if="it.kind === 'user'" class="uni-card card user-card" @click="open_user(it)">
                        <div class="uni-thumb user-thumb">
                            <user-avatar :user="it.data" :size="56" />
                        </div>
                        <div class="uni-info">
                            <div class="uni-line1">
                                <span class="hit-tag">用户</span>
                                <b class="uni-name">{{ it.data.nickname }}</b>
                                <span v-if="it.data.fzu_verified" class="user-cert">校内已认证</span>
                            </div>
                            <div class="uni-line2">大福食刻用户</div>
                            <div class="uni-line3">点击进入主页，查看点评、打卡与动态</div>
                        </div>
                    </article>
                    <article v-else class="uni-card card" @click="open_uni(it)">
                        <div class="uni-thumb img-fallback">
                            <img v-if="cover_url(it.data.cover_object_key)" :src="cover_url(it.data.cover_object_key)" alt="" loading="lazy" decoding="async">
                            <span v-else class="uni-char">{{ it.data.name.slice(0, 1) }}</span>
                        </div>
                        <div class="uni-info">
                            <div class="uni-line1">
                                <span class="hit-tag">{{ it.kind === 'point' ? '点位' : '档口' }}</span>
                                <b class="uni-name">{{ it.data.name }}</b>
                                <span v-if="uni_score(it.data)" class="uni-score score-num" :style="{ color: score_color(uni_score(it.data)) }">{{ fmt_score(uni_score(it.data)) }}<i>分</i></span>
                                <span v-else class="uni-na">暂无评分</span>
                            </div>
                            <div class="uni-line2">
                                <template v-if="it.kind === 'point'">{{ it.data.station_count || 0 }} 个档口</template>
                                <template v-else>{{ it.data.category || '档口' }}</template>
                            </div>
                            <div class="uni-line3">{{ uni_belong(it.data) }}</div>
                        </div>
                    </article>
                </template>
            </div>

            <!-- 当前类型下无结果（综合全空时走下面的无结果引导） -->
            <div v-if="!loading && !visible_entries.length && !has_no_result" class="empty-mini">
                {{ empty_text }}
            </div>

            <!-- 无结果：明确提示 + 热门引导（AC02 降级） -->
            <div v-if="!loading && !visible_entries.length && has_no_result" class="empty-block">
                <div class="empty-main">没找到「{{ f.q }}」相关内容</div>
                <div class="empty-sub">已收录学生街与周边门店的完整菜单，以及 8 个校内食堂的 28 个档口（食堂档口菜品仍在完善），可先试试下面的真实热搜</div>
                <div class="wordrow center">
                    <span v-for="w in hot_guide" :key="w" class="word" @click="go_word(w)">{{ w }}</span>
                </div>
            </div>

            <div class="pager" v-if="result.total > 12 && (f.resultType === 'all' || f.resultType === 'dish')">
                <el-pagination layout="prev, pager, next" :total="result.total" :page-size="12" v-model:current-page="f.page" @current-change="do_search" />
            </div>
        </template>
    </div>
</template>

<script setup>
/**
 * 搜索与地图页（美团地图式改版）：
 * 状态 A（无关键词）：满屏地图（tile-map，高德栅格底图）+ 顶部浮层搜索与区域标签 + 底部「附近推荐」抽屉
 * 状态 B（有关键词）：统一搜索三分组（点位/档口/菜品·带命中类型签）+ 筛选与排序 + 菜品结果
 * 业务逻辑沿用原版：search_all 统一搜索 + dishes 筛选 + URL 同步
 */
import { ref, reactive, computed, onMounted, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Close } from '@element-plus/icons-vue';
import { api_content } from '../api';
import { score_color, fmt_score, CANTEEN_TYPE_NAME, cover_url } from '../utils/format';
import { place_pins } from '../utils/amap';
import TileMap from '../components/tile-map.vue';
import DishCard from '../components/dish-card.vue';
import UserAvatar from '../components/user-avatar.vue';
import FilterPanel from '../components/filter-panel.vue';
import { useSearchStore } from '../stores/search';
import { build_filter_groups, default_keyword_groups, normalize_presets, ALL_TYPE_OPTIONS, SORT_OPTIONS, DEFAULT_PRESETS, PRICE_MIN, PRICE_MAX, RATING_MIN, RATING_MAX } from '../utils/filter-groups';

const search_store = useSearchStore();
/** 调起全站统一搜索弹窗，带当前关键词预填 */
function open_search() { search_store.open(f.q); }

// 口味 / 忌口分组：分组名称、排序、启用与关键词均由后台 filter_group / filter_option 配置
const keyword_groups = ref(default_keyword_groups());
// 筛选面板分组布局（后台 filter_group 配置顺序 / 名称 / 显隐；null 时用内置默认顺序）
const layout = ref(null);
// 常驻档位（人均 / 评分）：后台「筛选配置」维护，接口不可用时用内置默认
const presets = ref({ price: DEFAULT_PRESETS.price, rating: DEFAULT_PRESETS.rating });
// 排序 / 优先维度：排序为综合 / 最新 / 热门 / 价格，优先取后台「排序维度」配置
const dims = ref([]);
const sorts = SORT_OPTIONS.map((s) => ({ key: s.value, name: s.label }));
// 结果类型（参考图2 的「全部 / 商户 / 团购」一行）：综合=三类混排，也可只看某一类
const RESULT_TABS = [
    { value: 'all', label: '综合' },
    { value: 'point', label: '点位' },
    { value: 'station', label: '档口' },
    { value: 'dish', label: '菜品' },
    { value: 'user', label: '用户' },
];
const priority_options = computed(() => dims.value.map((d) => ({ value: d.key, label: d.name })));
const priority_value = computed(() => (
    dims.value.some((d) => d.key === f.sort) ? f.sort : null
));

// 筛选项可用性统计（推荐菜 / 营业状态 / 评分档位）
const filter_meta = reactive({
    recommended: 0,
    business: { open: 0, closed: 0 },
    ratings: [],
});
/**
 * 二级筛选面板分组（左分类 → 右胶囊）：
 * 与点位页共用 utils/filter-groups 的同一套构建逻辑，分组顺序 / 名称由后台配置
 */
const filter_groups = computed(() => build_filter_groups({
    layout: layout.value,
    type_options: ALL_TYPE_OPTIONS,
    type_value: f.canteenType,
    price_lo: f.priceMin ?? PRICE_MIN,
    price_hi: f.priceMax ?? PRICE_MAX,
    price_presets: presets.value.price,
    keyword_groups: keyword_groups.value,
    keyword_values: Object.fromEntries(keyword_groups.value.map((g) => [g.key, Array.isArray(f[g.key]) ? f[g.key] : []])),
    rating_presets: presets.value.rating,
    rating_lo: f.ratingMin ?? RATING_MIN,
    rating_hi: f.ratingMax ?? RATING_MAX,
    rating_counts: Object.fromEntries((filter_meta.ratings || []).map((r) => [Number(r.min), Number(r.count)])),
    // 排序（综合 / 最新 / 热门 / 价格）与优先（后台评分维度）两组：两页筛选面板都展示
    sort_options: SORT_OPTIONS,
    sort_value: f.sort,
    priority_options: priority_options.value,
    priority_value: priority_value.value,
}));
// 筛选按钮角标：有已选条件的分类个数
const filter_count = computed(() => filter_groups.value.filter((g) => g.picked).length);

// 热搜词：由后端 /search/hot 按真实数据生成（失败时回退到可命中的通用词）
const hot_words = ref(['夜宵', '早餐']);
// 无结果引导词与热搜同源，最多展示 4 个（r94：空态改为展示 8 个真实热搜词，
// 修合仓时把「大家还在搜」整块丢掉导致的回退 —— 搜不到东西时用户没有可点的引导）
const hot_guide = computed(() => hot_words.value.slice(0, 8));

// 本机搜索历史：仅记录不展示（历史词仍写入 localStorage，供后续版本恢复历史区用）
const HISTORY_KEY = 'dafu_search_history';
const HISTORY_MAX = 6;
// 历史词的运行时容器（push_search_history 读写都用它，从 localStorage 回填）
const search_history = ref([]);

const route = useRoute();
const router = useRouter();
const canteens = ref([]);
const loading = ref(false);
const result = ref({ list: [], total: 0 });
// 统一搜索四分组（点位/档口/菜品/用户，有关键词时才请求）
const uni = ref({ points: [], stations: [], dishes: [], users: [] });
const filter_open = ref(false);
// 是否已执行过一次搜索（用于区分「无结果」与「尚未搜索」）
const searched = ref(false);

// 筛选状态（URL query 同步：可分享可回退）
const f = reactive({
    q: route.query.q || '',
    canteenType: route.query.canteenType !== undefined ? Number(route.query.canteenType) : null,
    category: route.query.category || null,
    priceMin: route.query.priceMin != null && route.query.priceMin !== '' ? Number(route.query.priceMin) : null,
    priceMax: route.query.priceMax != null && route.query.priceMax !== '' ? Number(route.query.priceMax) : null,
    taste: route.query.taste ? String(route.query.taste).split(',') : [],
    taboo: route.query.taboo ? String(route.query.taboo).split(',') : [],
    ratingMin: route.query.ratingMin != null && route.query.ratingMin !== '' ? Number(route.query.ratingMin) : null,
    ratingMax: route.query.ratingMax != null && route.query.ratingMax !== '' ? Number(route.query.ratingMax) : null,
    // 营业状态：all 全部 / open 营业中 / closed 休息中
    businessStatus: route.query.businessStatus || 'all',
    // 只看推荐菜（is_recommended=1）
    recommended: route.query.recommended === '1',
    // 排序 / 优先共用同一个值：基础排序（综合/最新/热门/价格）或后台评分维度 key
    sort: route.query.sort || 'comprehensive', page: 1,
    // 结果类型：all 综合（点位/档口/菜品混排）/ point 点位 / station 档口 / dish 菜品
    resultType: ['all', 'point', 'station', 'dish'].includes(route.query.rt) ? route.query.rt : 'all',
});

/** 是否处于「已搜索但无结果」状态（分组与菜品都为空） */
const has_no_result = computed(() => (
    searched.value
    && result.value.list.length === 0
    && !uni.value.points.length
    && !uni.value.stations.length
    && !uni.value.dishes.length
    && !uni.value.users.length
));

/** 综合混排的类型优先级：菜品优先，其次档口、点位，用户最后 */
const KIND_WEIGHT = { dish: 0, station: 1, point: 2, user: 3 };

/** 条目价格：菜品取售价、点位取人均；档口无价格（价格排序时排最后） */
function entry_price(e) {
    const v = e.kind === 'dish' ? e.data.price : (e.kind === 'point' ? e.data.avg_price : null);
    return v == null || v === '' ? null : Number(v);
}

/**
 * 混排排序：先按类型（菜品优先），同类型内再按综合 / 最新 / 热门 / 价格
 * @param {Array<{kind: string, data: object}>} list
 */
function sort_entries(list) {
    const key = f.sort || 'comprehensive';
    const arr = [...list];
    const score = (e) => uni_score(e.data);
    const base = (a, b) => {
        if (key === 'new') {
            return Number(b.data.id) - Number(a.data.id);
        }
        if (key === 'hot') {
            return (Number(b.data.review_count) || 0) - (Number(a.data.review_count) || 0) || score(b) - score(a);
        }
        if (key === 'priceAsc' || key === 'priceDesc') {
            const dir = key === 'priceAsc' ? 1 : -1;
            const pa = entry_price(a);
            const pb = entry_price(b);
            if (pa === null && pb === null) return score(b) - score(a);
            if (pa === null) return 1;
            if (pb === null) return -1;
            return (pa - pb) * dir || score(b) - score(a);
        }
        return score(b) - score(a) || Number(a.data.id) - Number(b.data.id);
    };
    arr.sort((a, b) => (KIND_WEIGHT[a.kind] ?? 9) - (KIND_WEIGHT[b.kind] ?? 9) || base(a, b));
    return arr;
}

// 综合混排：菜品优先，其后档口、点位、用户；同类型内统一按当前排序
const all_entries = computed(() => sort_entries([
    ...(result.value.list || []).map((d) => ({ kind: 'dish', id: d.id, data: d })),
    ...(uni.value.stations || []).map((d) => ({ kind: 'station', id: d.id, data: d })),
    ...(uni.value.points || []).map((d) => ({ kind: 'point', id: d.id, data: d })),
    ...(uni.value.users || []).map((d) => ({ kind: 'user', id: d.id, data: d })),
]));
// 当前类型下要展示的条目
const visible_entries = computed(() => (
    f.resultType === 'all' ? all_entries.value : all_entries.value.filter((e) => e.kind === f.resultType)
));
// 各类型空态文案
const empty_text = computed(() => {
    if (f.resultType === 'point') return '没有匹配的点位，换个关键词试试';
    if (f.resultType === 'station') return '没有匹配的档口，换个关键词试试';
    if (f.resultType === 'dish') return '当前筛选条件下暂无匹配菜品，可尝试重置筛选';
    if (f.resultType === 'user') return '没有匹配的同学，换个昵称试试';
    return '当前筛选条件下暂无匹配内容，可尝试重置筛选';
});

/**
 * 切换结果类型：只影响展示与 URL，不重复请求
 * @param {string} v - all|point|station|dish
 */
function set_result_type(v) {
    if (f.resultType === v) return;
    f.resultType = v;
    const q = { ...route.query };
    if (v === 'all') delete q.rt; else q.rt = v;
    history.replaceState(null, '', `/search?${new URLSearchParams(q)}`);
}

/**
 * 点位 / 档口卡片点击：进入对应详情页
 * @param {{kind: string, data: object}} it
 */
function open_uni(it) {
    router.push(it.kind === 'point' ? `/canteen/${it.data.id}` : `/station/${it.data.id}`);
}

/**
 * 用户结果点击：进入个人主页
 * @param {{kind: string, data: object}} it
 */
function open_user(it) {
    router.push(`/user/${it.data.id}`);
}

// ===== 地图首页态（状态 A）：区域标签 + 高德地图 + 推荐列表 =====
// 区域标签与点位类型对齐：推荐=全部，食堂=0 校内食堂，永嘉=1 永嘉天地，学生街=2 学生街
const AREAS = [
    { key: 'all', label: '推荐', type: 'all' },
    { key: 'canteen', label: '食堂', type: 0 },
    { key: 'yongjia', label: '永嘉', type: 1 },
    { key: 'street', label: '学生街', type: 2 },
];
const area = ref('all');
/** ?focus=id：从详情 / AI 推荐「在地图上查看」进入时，只聚焦该点位 */
const focus_id = ref(Number(route.query.focus) || 0);
const map_ref = ref(null);
const sheet_el = ref(null);
const map_failed = ref(false);
/** 地图初始中心（GCJ-02，福州大学旗山校区） */
const MAP_CENTER = { lat: 26.0568, lng: 119.1961 };
// 地图点位（全站唯一地图数据源，place_pins 见 utils/amap）
const pins = ref([]);
const rec_list = computed(() => {
    const a = AREAS.find((x) => x.key === area.value);
    const src = a.type === 'all' ? pins.value : pins.value.filter((p) => Number(p.type) === Number(a.type));
    return [...src].sort((x, y) => (Number(y.avg_score) || 0) - (Number(x.avg_score) || 0));
});
/** 地图上要画的点位：有 focus 时只画目标点位，否则跟区域标签联动（与下方推荐列表同源） */
const area_pins = computed(() => {
    if (focus_id.value) {
        const hit = pins.value.filter((p) => Number(p.id) === focus_id.value);
        if (hit.length) return hit;
    }
    const a = AREAS.find((x) => x.key === area.value);
    return a.type === 'all' ? pins.value : pins.value.filter((p) => Number(p.type) === Number(a.type));
});

// 底部推荐抽屉：可上下拖，松手吸附到四档高度（占总高比例）
// 最低档 0.16 只露把手 + 「附近推荐」标题，把地图视野最大化让出来；
// 最高档 0.80 留出顶部搜索框的位置，不拉满盖掉搜索和标签。
// 默认停在第二档 0.46（与改版前的默认视觉一致）。
const SHEET_STEPS = [0.16, 0.46, 0.68, 0.80];
const sheet_level = ref(1);
// 拖动过程中用像素高度跟手，松手后交回百分比档位（走 CSS 过渡）
const sheet_px = ref(0);
const sheet_dragging = ref(false);
let sheet_drag = null;

/** 抽屉高度 → CSS 变量（抽屉本身和右侧悬浮按钮都靠 --sheet-h 定位） */
const page_style = computed(() => ({
    '--sheet-h': sheet_px.value ? `${sheet_px.value}px` : `${SHEET_STEPS[sheet_level.value] * 100}%`,
}));

/**
 * 按下抽屉把手 / 标题栏：开始拖
 * @param {PointerEvent} e
 */
function sheet_grab(e) {
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest('.sheet-more')) return; // 「全部 ›」是按钮，不参与拖动
    const host = sheet_el.value?.parentElement;
    sheet_drag = {
        y: e.clientY,
        from: sheet_el.value?.offsetHeight || 0,
        moved: 0,
        max: host?.clientHeight || window.innerHeight,
    };
    sheet_dragging.value = true;
    window.addEventListener('pointermove', sheet_move);
    window.addEventListener('pointerup', sheet_release);
}

/**
 * 拖动中：实时改抽屉高度（跟手）
 * @param {PointerEvent} e
 */
function sheet_move(e) {
    if (!sheet_drag) return;
    const dy = sheet_drag.y - e.clientY;
    sheet_drag.moved = Math.max(sheet_drag.moved, Math.abs(dy));
    const h = sheet_drag.from + dy;
    // 下限压到 0.16（最低档），上限 0.86（不超过最高档太多）
    sheet_px.value = Math.min(sheet_drag.max * 0.86, Math.max(sheet_drag.max * 0.16, h));
}

/** 松手：吸附到最近的一档；几乎没动就当成点击（开合） */
function sheet_release() {
    window.removeEventListener('pointermove', sheet_move);
    window.removeEventListener('pointerup', sheet_release);
    const d = sheet_drag;
    sheet_drag = null;
    sheet_dragging.value = false;
    if (!d) return;
    if (d.moved < 6) {
        set_sheet(sheet_level.value === 0 ? 1 : 0);
        return;
    }
    const ratio = sheet_px.value / d.max;
    let best = 0;
    SHEET_STEPS.forEach((lv, i) => {
        if (Math.abs(lv - ratio) < Math.abs(SHEET_STEPS[best] - ratio)) best = i;
    });
    set_sheet(best);
}

/**
 * 切到某一档高度（0 收起 / 1 半开 / 2 全开）
 * @param {number} i 档位下标
 */
function set_sheet(i) {
    sheet_px.value = 0;
    sheet_level.value = i;
    // 只有收回最小档才重新框地图：拉高时地图本来就快被盖住，
    // 跟着缩会把点位挤成一小坨，不如保持原来的视野。
    if (i === 0) setTimeout(fit_map, 250);
}

/**
 * 星级整数（评分四舍五入到整星，用于列表卡片 ★ 展示）
 * @param {Object} c
 */
function stars_of(c) {
    return Math.round(Number(c.avg_score) || 0);
}

/**
 * 档口数（后端不同接口字段名不一：station_count / stations_count）
 * @param {Object} c
 */
function station_of(c) {
    return c.station_count ?? c.stations_count ?? null;
}

/**
 * 点位到校区中心的球面距离（米）：GCJ-02 与底图同源，误差可忽略
 * @param {Object} p - 带 lat/lng 的点位
 */
function meters_from_center(p) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const { lng: lng0, lat: lat0 } = MAP_CENTER;
    const d_lat = rad(Number(p.lat) - lat0);
    const d_lng = rad(Number(p.lng) - lng0);
    const a = Math.sin(d_lat / 2) ** 2
        + Math.cos(rad(lat0)) * Math.cos(rad(Number(p.lat))) * Math.sin(d_lng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(Math.min(1, a)));
}

/**
 * 距离文案（<1km 用米，否则一位小数公里；无坐标不显示）
 * @param {Object} c
 */
function dist_text(c) {
    if (c.lat == null || c.lng == null) return '';
    const m = meters_from_center(c);
    return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;
}

/** 回到校区中心（定位按钮） */
function recenter() {
    fit_map();
}

/**
 * 让地图框住当前区域的所有点位（顶部搜索浮层 + 底部抽屉都要让开，否则点位被压住看不见）
 */
function fit_map() {
    // 等一帧再量：转屏/拉伸后布局刚变，立刻量会拿到旧尺寸，框出来的视野会偏大
    requestAnimationFrame(() => {
        const rect = sheet_el.value?.getBoundingClientRect();
        const bottom = rect ? Math.max(0, window.innerHeight - rect.top) + 12 : 360;
        // top 让开搜索框 + 标签行，再加上气泡自身高度，避免气泡钻到浮层底下
        map_ref.value?.fit(area_pins.value, { top: 132, right: 20, bottom, left: 20 });
    });
}

/**
 * 打开点位详情（地图气泡点击）
 * @param {Object} c 点位
 */
function open_canteen(c) {
    router.push(`/canteen/${c.id}`);
}

/**
 * 切换区域标签（联动地图标记与推荐列表）
 * @param {string} k
 */
function set_area(k) {
    area.value = k;
    // 手动切换区域即退出单点聚焦，避免一直只画一个点
    focus_id.value = 0;
    if (route.query.focus) router.replace({ query: { ...route.query, focus: undefined } });
    fit_map();
}

/** 是否处于地图首页态（无关键词且无品类筛选） */
const in_state_a = computed(() => !f.q.trim() && !f.category);

/**
 * 记录一条搜索关键词（去重前置，最多保留 HISTORY_MAX 条）
 * @param {string} kw - 关键词
 */
function push_search_history(kw) {
    const t = String(kw || '').trim();
    if (!t) return;
    const next = [t, ...search_history.value.filter((x) => x !== t)].slice(0, HISTORY_MAX);
    search_history.value = next;
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch { /* 本地存储不可用则忽略 */ }
}

/**
 * 执行搜索并同步 URL（/dishes 筛选 + /search 统一搜索双路）
 */
async function do_search() {
    loading.value = true;
    searched.value = true;
    try {
        const params = { ...f, taste: f.taste.join(','), taboo: f.taboo.join(',') };
        if (f.q) push_search_history(f.q);
        const data = await api_content.dishes(params);
        result.value = data;
        // 统一搜索三分组（仅有关键词时）
        if (f.q) {
            uni.value = await api_content.search_all(f.q);
        } else {
            uni.value = { points: [], stations: [], dishes: [], users: [] };
        }
        // URL 同步（可分享）
        const q = { ...route.query };
        if (f.q) q.q = f.q; else delete q.q;
        if (f.canteenType !== null) q.canteenType = f.canteenType; else delete q.canteenType;
        if (f.category) q.category = f.category; else delete q.category;
        if (f.priceMin !== null) q.priceMin = f.priceMin; else delete q.priceMin;
        if (f.priceMax !== null) q.priceMax = f.priceMax; else delete q.priceMax;
        if (f.taste.length) q.taste = f.taste.join(','); else delete q.taste;
        if (f.taboo.length) q.taboo = f.taboo.join(','); else delete q.taboo;
        if (f.ratingMin !== null) q.ratingMin = f.ratingMin; else delete q.ratingMin;
        if (f.ratingMax !== null) q.ratingMax = f.ratingMax; else delete q.ratingMax;
        if (f.businessStatus !== 'all') q.businessStatus = f.businessStatus; else delete q.businessStatus;
        if (f.recommended) q.recommended = '1'; else delete q.recommended;
        if (f.sort && f.sort !== 'comprehensive') q.sort = f.sort; else delete q.sort;
        if (f.resultType !== 'all') q.rt = f.resultType; else delete q.rt;
        history.replaceState(null, '', `/search?${new URLSearchParams(q)}`);
    } finally {
        loading.value = false;
    }
}

/**
 * 清空关键词回到搜索首页态
 */
function clear_kw() {
    f.q = '';
    searched.value = false;
    uni.value = { points: [], stations: [], dishes: [], users: [] };
}

/**
 * 词组点击：以该词执行搜索（写入 URL 与本机历史）
 * @param {string} t - 词组
 */
function go_word(t) {
    f.q = t;
    f.page = 1;
    do_search();
}

/**
 * 统一搜索行展示评分（点位 avg_score / 档口菜品 rating_avg，兼容字段命名波动）
 * @param {Object} item
 */
function uni_score(item) {
    return Number(item.avg_score ?? item.rating_avg) || 0;
}

/**
 * 统一搜索行展示所属（点位地址 / 档口食堂 / 菜品窗口）
 * @param {Object} item
 */
function uni_belong(item) {
    return item.location || item.canteen_name || item.station_name || '';
}

/**
 * 标签切换
 * @param {string} field - taste|taboo
 * @param {string} t
 */
function toggle_tag(field, t) {
    if (!Array.isArray(f[field])) f[field] = [];
    const arr = f[field];
    const i = arr.indexOf(t);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(t);
    do_search();
}

/**
 * 切换排序
 * @param {string} key
 */
function set_sort(key) {
    f.sort = key;
    do_search();
}

/**
 * 清除品类筛选
 */
function clear_category() {
    f.category = null;
    do_search();
}

/**
 * 点位类型筛选（null 为全部）
 * @param {number|null} t
 */
function set_canteen_type(t) {
    f.canteenType = f.canteenType === t ? null : t;
    do_search();
}

/**
 * 二级筛选面板点选：按分类落到对应的筛选状态（面板只负责视觉与上报）
 * @param {string} key - 分组 key
 * @param {*} value - 选项值
 */
function on_pick(key, value) {
    if (key === 'canteenType') set_canteen_type(value);
    else if (key === 'sort' || key === 'priority') set_sort(value);
    else if (keyword_groups.value.some((g) => g.key === key)) toggle_tag(key, value);
}

/**
 * 区间型分组（人均价格 / 评分双端滚轮）：
 * 价格 0 视作无下限、100 视作无上限；评分 0 视作无下限、5 视作无上限
 * @param {string} key - 分组 key
 * @param {number} lo - 最低值
 * @param {number} hi - 最高值
 */
function on_range(key, lo, hi) {
    if (key === 'price') {
        f.priceMin = lo > PRICE_MIN ? lo : null;
        f.priceMax = hi < PRICE_MAX ? hi : null;
    } else if (key === 'rating') {
        f.ratingMin = lo > RATING_MIN ? lo : null;
        f.ratingMax = hi < RATING_MAX ? hi : null;
    } else {
        return;
    }
    do_search();
}

/**
 * 重置筛选条件（保留当前关键词，只清空筛选项并回到第一页）
 */
function reset_filters() {
    Object.assign(f, {
        canteenType: null, category: null, priceMin: null, priceMax: null,
        taste: [], taboo: [], ratingMin: null, ratingMax: null, businessStatus: 'all', recommended: false,
        sort: 'comprehensive', page: 1,
    });
    do_search();
}

/**
 * 加载热搜词与筛选项元数据（失败静默降级，不阻塞搜索主流程）
 */
async function load_filters_meta() {
    try {
        const words = await api_content.hot_keywords();
        if (Array.isArray(words) && words.length) hot_words.value = words;
    } catch { /* 热搜接口不可用则保留兜底词 */ }
    try {
        const kw = await api_content.filter_keywords();
        // 优先使用后台分组配置（名称 / 排序 / 启用 / 关键词），旧接口结构时回落到 taste/taboo
        if (kw && Array.isArray(kw.groups) && kw.groups.length) {
            keyword_groups.value = kw.groups
                .filter((g) => g.enabled !== false && Array.isArray(g.keywords) && g.keywords.length)
                .map((g) => ({
                    key: String(g.key),
                    label: String(g.label || g.key),
                    sort: Number(g.sort) || 0,
                    keywords: g.keywords.map(String),
                }));
        } else if (kw) {
            if (Array.isArray(kw.taste) && kw.taste.length) keyword_groups.value[0].keywords = kw.taste.map(String);
            if (Array.isArray(kw.taboo) && kw.taboo.length) keyword_groups.value[1].keywords = kw.taboo.map(String);
        }
        // 常驻档位（人均 / 评分）：后台「筛选配置」维护
        if (kw && kw.presets) presets.value = normalize_presets(kw.presets);
        // 分组布局（顺序 / 名称 / 显隐）：后台 filter_group 配置，两页共用
        if (kw && Array.isArray(kw.layout)) layout.value = kw.layout;
    } catch { /* 关键词接口不可用则保留兜底 */ }
    try {
        const opt = await api_content.filter_options();
        if (opt && opt.business) filter_meta.business = opt.business;
        if (opt && Number(opt.recommended) > 0) filter_meta.recommended = Number(opt.recommended);
        if (opt && Array.isArray(opt.ratings)) filter_meta.ratings = opt.ratings;
    } catch { /* 元数据接口不可用则保留默认 */ }
    if (!filter_meta.recommended) f.recommended = false;
    // 评分自定义区间：URL 回填数值收敛到 0-5，并保证下限不大于上限
    if (f.ratingMin !== null) f.ratingMin = Math.min(RATING_MAX, Math.max(RATING_MIN, Number(f.ratingMin) || 0));
    if (f.ratingMax !== null) f.ratingMax = Math.min(RATING_MAX, Math.max(RATING_MIN, Number(f.ratingMax) || RATING_MAX));
    if (f.ratingMin !== null && f.ratingMax !== null && f.ratingMin > f.ratingMax) {
        [f.ratingMin, f.ratingMax] = [f.ratingMax, f.ratingMin];
    }
}

/** 加载后台「排序维度」：与点位页同口径（全部维度、仅有真实评分数据的），作为筛选面板「优先」组选项 */
async function load_dims() {
    try {
        dims.value = (await api_content.dimensions(undefined, true)) || [];
    } catch { dims.value = []; }
}

onMounted(async () => {
    load_filters_meta();
    load_dims();
    // 回填本机搜索历史（只记录不展示）
    try {
        const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
        if (Array.isArray(raw)) search_history.value = raw;
    } catch { /* 坏数据忽略 */ }
    try {
        const data = await api_content.canteens();
        // 接口 data 可能是 {list,total} 也可能是纯数组，两种都接住（否则地图点位会全空）
        const list = Array.isArray(data) ? data : (data?.list || []);
        canteens.value = list;
        pins.value = place_pins(list);
        // 深链聚焦：区域标签跟随目标点位类型，地图只框住该点位
        if (focus_id.value) {
            const focus = pins.value.find((p) => Number(p.id) === focus_id.value);
            const a = focus && AREAS.find((x) => x.type !== 'all' && Number(x.type) === Number(focus.type));
            if (a) area.value = a.key;
        }
        nextTick(fit_map);
    } catch {
        canteens.value = [];
    }
    // 带关键词进入（如首页品类跳转）直接出结果，否则停在地图首页态
    if (f.q || f.category) await do_search();
});</script>

<style scoped>
/* ============================================================
   页面容器两态
   - map-mode：满屏地图，根节点吃满 app-main 剩余高度，内部全绝对定位
   - list-mode：搜索结果列表，回落常规居中列（等价原 .page-wrap）
   ============================================================ */
.search-page.map-mode {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--page);
    /* 底部抽屉高度（地图上的悬浮元素都靠它算落点，展开时由 :has 切） */
    --sheet-h: 46%;
    /* 底部 tabbar 实际高度（含安全区），抽屉与悬浮按钮都要让开它 */
    --tab-h: calc(68px + env(safe-area-inset-bottom));
    /* 抽屉实际占掉的底部空间 */
    --sheet-off: calc(var(--sheet-h) + var(--tab-h));
}


.search-page.list-mode {
    max-width: 100%;
    margin: 0 auto;
    padding: 0 var(--sp-4) var(--sp-6);
}
@media (min-width: 769px) {
    .search-page.list-mode { max-width: 1080px; padding: 0 var(--sp-5) var(--sp-8); }
}

/* ===== 地图层：铺满整页（加载失败时用静态导览图兜底，不再二次跳转） ===== */
.map-stage {
    position: absolute;
    inset: 0;
    isolation: isolate; /* 隔离高德内部高 z-index，避免压住浮层 */
    z-index: 0;
}
.map-canvas { width: 100%; height: 100%; }
/* 地图气泡：评分胶囊 + 点位短名（锚点在气泡底部中心，指向真实坐标） */
.bub { display: flex; flex-direction: column; align-items: center; gap: var(--sp-hair); }
.bub b {
    background: var(--brand);
    color: var(--paper);
    font-size: var(--text-xs);
    font-weight: 800;
    line-height: 1;
    padding: var(--sp-1) var(--sp-2);
    border-radius: var(--radius-pill);
    white-space: nowrap;
    box-shadow: 0 2px 6px rgba(140, 110, 60, 0.35);
}
.bub.dim b { background: #8B7B5E; }
.bub span {
    font-size: var(--text-xs);
    font-weight: 700;
    color: #5C4A2E;
    background: rgba(255, 253, 245, 0.94);
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
    white-space: nowrap;
    box-shadow: 0 1px 3px rgba(140, 110, 60, 0.22);
}
.map-fallback { width: 100%; height: 100%; object-fit: cover; display: block; }
/* 左下角地图标识：始终贴在底部抽屉上沿外侧 */
.map-brand {
    position: absolute;
    left: 10px;
    bottom: calc(var(--sheet-off) + 10px);
    z-index: 5;
    font-size: var(--text-xs);
    font-weight: 600;
    color: #8A7B62;
    background: rgba(255, 253, 245, 0.9);
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
    transition: bottom var(--dur-base) var(--ease-out);
}

/* ===== 右侧快捷入口（必吃榜 / 收藏）+ 定位按钮 ===== */
.side-fabs {
    position: absolute;
    right: 10px;
    bottom: calc(var(--sheet-off) + 68px);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    z-index: 5;
    transition: bottom var(--dur-base) var(--ease-out);
}
.fab {
    width: 48px;
    padding: var(--sp-2) 0 var(--sp-2);
    border: none;
    border-radius: var(--radius-12);
    background: var(--paper);
    color: #5C4A2E;
    box-shadow: 0 2px 10px rgba(140, 110, 60, 0.2);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-1);
    font-size: var(--text-xs);
    font-weight: 700;
    font-family: inherit;
    cursor: pointer;
}
.fab:hover { color: var(--brand-dark); }
.locate-btn {
    position: absolute;
    right: 10px;
    bottom: calc(var(--sheet-off) + 14px);
    width: 44px;
    height: var(--control-height-touch);
    border: none;
    border-radius: var(--radius-circle);
    background: var(--paper);
    color: var(--brand-dark);
    box-shadow: 0 2px 10px rgba(140, 110, 60, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 5;
    transition: bottom var(--dur-base) var(--ease-out);
}

/* ===== 顶部浮层：胶囊搜索框 + 区域标签 ===== */
.float-top {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    padding: var(--sp-3) var(--sp-3) 0;
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    z-index: 8;
    pointer-events: none; /* 空白处不挡地图拖动 */
}
.float-top > * { pointer-events: auto; }
.pill-search {
    height: var(--control-height-touch);
    background: var(--paper);
    border-radius: var(--radius-pill);
    box-shadow: 0 2px 12px rgba(140, 110, 60, 0.18);
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: 0 var(--sp-4);
    cursor: pointer;
    transition: box-shadow var(--dur-page) var(--ease-soft);
}
.pill-search:hover { box-shadow: 0 4px 18px rgba(140, 110, 60, 0.26); }
.pill-ph {
    flex: 1;
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.pill-search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: var(--text-sm);
    color: var(--ink);
    font-family: inherit;
}
.pill-search input::placeholder { color: var(--ink-2); }
.pill-clear { color: var(--ink-2); cursor: pointer; flex-shrink: 0; }
.pill-chips { display: flex; gap: var(--sp-2); overflow-x: auto; padding-bottom: var(--sp-hair); }
.pill-chips::-webkit-scrollbar { display: none; }
.pill-chip {
    flex-shrink: 0;
    height: var(--control-height-sm);
    padding: 0 var(--sp-4);
    border-radius: var(--radius-pill);
    background: var(--paper);
    box-shadow: 0 2px 8px rgba(140, 110, 60, 0.16);
    color: #5C4A2E;
    font-size: var(--text-xs);
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.pill-chip.on { background: var(--brand); color: var(--paper); box-shadow: 0 3px 10px rgba(201, 138, 30, 0.35); }


/* ===== 底部抽屉：附近推荐（移动端让开底部 tabbar） ===== */
.sheet {
    position: absolute;
    left: 0;
    right: 0;
    bottom: var(--tab-h, 62px); /* 底部 tabbar 高度，桌面端在 media 里归零 */
    height: var(--sheet-h);
    background: var(--paper);
    border-radius: var(--radius-16) var(--radius-16) 0 0;
    box-shadow: 0 -6px 26px rgba(140, 110, 60, 0.18);
    display: flex;
    flex-direction: column;
    z-index: 6;
    transition: height var(--dur-base) var(--ease-out);
}
/* 拖动中跟手，不能有过渡，否则会拖出「粘手」的滞后感 */
.sheet.dragging { transition: none; }
.sheet.dragging .sheet-bar i { background: var(--brand); }
.sheet-bar { padding: var(--sp-2) 0 var(--sp-1); display: flex; justify-content: center; cursor: grab; flex-shrink: 0; touch-action: none; }
.sheet-bar i { width: 34px; height: 4px; border-radius: var(--radius-pill); background: var(--line); display: block; }
.sheet-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: var(--sp-hair) var(--sp-4) var(--sp-2);
    flex-shrink: 0;
    cursor: grab;
    touch-action: none; /* 拖抽屉时别让浏览器把手势当页面滚动 */
}
.sheet-head b { font-size: var(--text-base); color: var(--ink); }
.sheet-more { font-size: var(--text-xs); color: var(--ink-2); cursor: pointer; }
.sheet-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--sp-4) var(--sp-4); -webkit-overflow-scrolling: touch; }

/* 点位卡（美团式：缩略图 + 名称 + 星级评分 + 品类位置 + 距离） */
.poi {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) 0;
    border-bottom: 1px solid var(--line);
    cursor: pointer;
}
.poi:last-child { border-bottom: none; }
.poi:active { background: #FBF3DC; }
.poi-thumb { width: 74px; height: 74px; border-radius: var(--radius-12); object-fit: cover; flex-shrink: 0; display: block; }
.poi-main { flex: 1; min-width: 0; }
.poi-name { font-size: var(--text-base); font-weight: 800; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.poi-rate { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-1); flex-wrap: wrap; }
.poi-stars { display: inline-flex; gap: 1px; }
.poi-stars i { font-size: var(--text-xs); font-style: normal; color: #E7DFCE; line-height: 1; }
.poi-stars i.on { color: var(--star); }
.poi-score { font-size: var(--text-xs); color: var(--brand-dark); font-weight: 800; }
.poi-none { font-size: var(--text-xs); color: var(--ink-2); }
.poi-dim { font-size: var(--text-xs); color: var(--ink-2); }
.poi-loc {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin-top: var(--sp-2);
    font-size: var(--text-xs);
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.poi-type { flex-shrink: 0; font-size: var(--text-xs); font-weight: 700; background: var(--brand-light); color: var(--ink-3); padding: 1px var(--sp-2); border-radius: var(--radius-6); }
.poi-dist { flex-shrink: 0; align-self: flex-start; font-size: var(--text-xs); color: var(--ink-2); }
.poi-empty { font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-5) 0; text-align: center; }

/* ===== 顶部搜索条（搜索结果态）：纸面输入框 + 墨色方形搜索钮 ===== */
.search-top { display: flex; gap: var(--sp-2); padding-top: var(--sp-2); }
.search-input {
    flex: 1;
    height: 38px;
    background: var(--paper);
    border: 1px solid #E8D5C0;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: 0 var(--sp-3);
    cursor: pointer;
}
.search-ph {
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.search-input input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: var(--text-xs);
    color: var(--ink);
    font-family: inherit;
}
.search-input input::placeholder { color: var(--ink-2); }
.clear-ico { color: var(--ink-2); cursor: pointer; flex-shrink: 0; }
.sqbtn {
    width: 38px;
    height: var(--control-height-md);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--ink);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
}

/* ===== 品类签 ===== */
.cat-tag {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    margin-top: var(--sp-3);
    font-size: var(--text-xs);
    color: var(--ink-3);
    background: var(--brand-light);
    border-radius: var(--radius-sm);
    padding: var(--sp-1) var(--sp-3);
    font-weight: 600;
}
.cat-close { cursor: pointer; }

/* ===== 状态 A：词组区（微圆角纸面词块，全部可点击） ===== */
.sect { font-size: var(--text-sm); font-weight: 700; padding: var(--sp-5) var(--sp-hair) 0; }
.wordrow { display: flex; gap: var(--sp-3); padding: var(--sp-3) 0 0; flex-wrap: wrap; }
.wordrow.center { justify-content: center; }
.word-empty { font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-3) var(--sp-hair) 0; }
.word {
    min-width: 88px;
    height: 32px;
    padding: 0 var(--sp-4);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: var(--text-xs);
    color: #5C4A2E;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.word:hover { background: #FBF3DC; color: var(--brand-dark); }

/* ===== 状态 B：结果区（类型切换 + 混排卡片） ===== */
/* ===== 结果类型切换（综合 / 点位 / 档口 / 菜品）：位于排序筛选栏上方 ===== */
.type-tabs {
    display: flex;
    gap: var(--sp-1);
    margin-top: var(--sp-5);
    padding: var(--sp-1);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    width: fit-content;
    max-width: 100%;
    overflow-x: auto;
    box-shadow: var(--shadow-soft);
}
.type-tab {
    flex-shrink: 0;
    border: 0;
    background: none;
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--ink-2);
    border-radius: var(--radius-pill);
    padding: var(--sp-2) var(--sp-4);
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.type-tab:hover { color: var(--brand-dark); }
.type-tab.on { background: var(--brand); color: var(--paper); font-weight: 700; box-shadow: 0 2px 6px rgba(201, 138, 30, .28); }

/* ===== 点位 / 档口卡片：与菜品卡片同一套尺寸与信息层级 ===== */
.uni-card { display: flex; gap: var(--sp-3); padding: var(--sp-3); cursor: pointer; align-self: start; transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out); }
.uni-card:hover { transform: translateY(-2px); box-shadow: 0 7px 0 rgba(61, 47, 30, .16); }
.uni-thumb {
    width: 96px;
    height: 96px;
    aspect-ratio: 1 / 1;
    align-self: start;
    border-radius: var(--radius-12);
    border: 2px solid var(--ink);
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
}
.uni-thumb img { width: 100%; height: 100%; object-fit: cover; }
.uni-char { font-size: var(--text-3xl); font-weight: 700; color: var(--ink-3); }
.uni-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.uni-line1 { display: flex; align-items: baseline; gap: var(--sp-2); min-width: 0; }
.uni-line1 .uni-name { font-weight: 700; font-size: var(--text-base); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.uni-score { font-size: var(--text-lg); flex-shrink: 0; margin-left: auto; }
.uni-score i { font-style: normal; font-size: var(--text-xs); font-weight: 400; margin-left: 1px; }
.uni-na { margin-left: auto; flex-shrink: 0; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.uni-line2 { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); }
.uni-line3 { font-size: var(--text-xs); color: var(--ink-2); margin-top: auto; padding-top: var(--sp-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hit-tag {
    flex-shrink: 0;
    font-size: var(--text-xs);
    background: var(--brand-light);
    color: var(--ink-3);
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
    font-weight: 600;
}

/* 用户结果卡：头像不描墨边，认证签与列表页同款 */
.user-thumb { border: none; background: var(--page); }
.user-cert {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--brand);
    border: 1px solid var(--brand);
    border-radius: var(--radius-6);
    padding: 1px var(--sp-2);
    margin-left: auto;
}

/* ===== 工具行：排序 tabs + 筛选开关 ===== */
.tool-row { display: flex; align-items: center; gap: var(--sp-3); margin-top: var(--sp-5); }
.sort-tabs { display: flex; gap: var(--sp-hair); flex: 1; min-width: 0; overflow-x: auto; }
.sort-tab { font-size: var(--text-xs); padding: var(--sp-2) var(--sp-3); cursor: pointer; border-radius: var(--radius-sm); color: var(--ink-2); font-weight: 600; white-space: nowrap; }
.sort-tab:hover { color: var(--brand-dark); }
.sort-tab.on { background: var(--paper); color: var(--brand-dark); font-weight: 700; box-shadow: var(--shadow-soft); }
.filter-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: #5C4A2E;
    font-weight: 600;
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: var(--sp-2) var(--sp-3);
    cursor: pointer;
}
.filter-toggle.on { color: var(--brand-dark); border-color: var(--brand); }
/* 已选条件个数角标 */
.f-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 15px;
    height: 15px;
    padding: 0 var(--sp-1);
    border-radius: var(--radius-pill);
    background: var(--brand);
    color: var(--paper);
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 800;
    line-height: 1;
}

/* ===== 菜品结果网格 ===== */
/* 结果卡片最小列宽 320：低于此宽度（如 600px 视口两列只剩 276px）时自动落成一列，
   避免 120px 方图 + 右侧五行被挤到重叠 */
.result-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: var(--sp-3); margin-top: var(--sp-4); }

/* ===== 无结果降级：明确提示 + 热门引导 ===== */
.empty-block {
    text-align: center;
    padding: var(--sp-7) var(--sp-4);
    margin-top: var(--sp-4);
    background: var(--paper);
    border-radius: var(--radius);
    box-shadow: var(--shadow-soft);
}
.empty-main { font-size: var(--text-sm); font-weight: 700; }
.empty-sub { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-2); }
.empty-mini {
    margin-top: var(--sp-3);
    padding: var(--sp-6) var(--sp-4);
    text-align: center;
    font-size: var(--text-xs);
    color: var(--ink-2);
    background: var(--paper);
    border-radius: var(--radius);
    box-shadow: var(--shadow-soft);
}
.empty-block .wordrow { justify-content: center; margin-top: var(--sp-4); }
.pager { display: flex; justify-content: center; margin-top: var(--sp-4); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 桌面端顶栏常驻且已展示搜索框（含当前关键词），页内不再重复一个搜索条 */
    .search-top { display: none; }
    .search-input, .sqbtn { height: var(--control-height-touch); }
    .search-input input { font-size: var(--text-sm); }
    /* 结果卡片流：桌面固定 2 列（替代移动端 auto-fill 自适应，节奏更稳）；筛选条与推荐区保持全宽不动 */
    .result-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); margin-top: var(--sp-5); }

    /* ===== 地图页桌面档：顶栏在，抽屉贴底不再让开 tabbar，卡片两列 ===== */
    .search-page.map-mode { --sheet-h: 42%; --tab-h: 0px; --sheet-off: var(--sheet-h); }

    .sheet { bottom: 0; }
    .float-top { padding: var(--sp-4) var(--sp-5) 0; }
    /* 桌面端顶栏常驻，统一搜索框已在顶栏；地图页不再重复放胶囊搜索条（一页只留一个搜索栏） */
    .pill-search { display: none; }
    .sheet-head { padding: var(--sp-hair) var(--sp-6) var(--sp-3); }
    .sheet-list {
        padding: 0 var(--sp-6) var(--sp-4);
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        column-gap: var(--sp-6);
        align-content: start;
    }
    .poi-empty { grid-column: 1 / -1; }
    .side-fabs { right: 20px; }
    .locate-btn { right: 20px; width: 46px; height: var(--control-height-lg); }
    .map-brand { left: 20px; font-size: var(--text-xs); }
}

/* ===== 桌面适配二档（≥1200）===== */
@media (min-width: 1200px) {
    /* 超宽屏：结果 3 列并加大列距 */
    .result-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-4); }
}
</style>
