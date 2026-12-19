<template>
    <div class="page-wrap home">
        <!-- 1. 就餐场景四格 → /list?type=N（无标题行，直接图标入口） -->
        <div class="scence fade-up">
            <div v-for="s in SCENES" :key="s.type" class="scene-card" @click="$router.push(`/list?type=${s.type}`)">
                <span class="simg"><img :src="s.img" :alt="s.label"></span>
                <div class="t">{{ s.label }}</div>
            </div>
        </div>

        <!-- 2. 推荐区：右上角切换「菜品 / 榜单」
             菜品 = 为你推荐（前 6 个）+ 热门推荐（固定 6 个）
             榜单 = 日/周/月/总 × 人气/口碑/点赞，完整榜单直接展示在首页 -->
        <div class="feed fade-up">
            <div class="feed-head">
                <b>{{ tab === 'dish' ? '推荐' : '榜单' }}</b>
                <div class="seg" role="tablist">
                    <span :class="{ on: tab === 'dish' }" role="tab" @click="set_tab('dish')">菜品</span>
                    <span :class="{ on: tab === 'rank' }" role="tab" @click="set_tab('rank')">榜单</span>
                </div>
            </div>

            <!-- 2.1 菜品 -->
            <div v-show="tab === 'dish'">
                <template v-if="rec_display.length">
                    <div class="subhead">为你推荐</div>
                    <div class="dishgrid">
                        <article v-for="r in rec_display" :key="`rec_${r.id}`" class="dishcard" :class="r.is_dish ? 'kind-dish' : 'kind-station'" role="button" tabindex="0" :aria-label="'查看：'+r.name" @click="r.is_dish ? go_dish(r) : go_station(r.id)" @keydown.enter="r.is_dish ? go_dish(r) : go_station(r.id)" @keydown.space.prevent="r.is_dish ? go_dish(r) : go_station(r.id)">
                            <div class="dcover" :class="{ fallback: !r.img }">
                                <img v-if="r.img" :src="r.img" loading="lazy" alt="">
                                <span v-else class="fallback-char">{{ r.name.slice(0, 1) }}</span>
                            </div>
                            <div class="dbody">
                                <b class="dname">{{ r.name }}</b>
                                <div class="dsub">{{ r.sub }}</div>
                                <div class="dmeta">
                                    <span class="dscore">★ {{ fmt_score(r.score) }}</span>
                                    <span class="dcnt">{{ r.count ? r.count + ' 条' : '暂无点评' }}</span>
                                    <span v-if="r.is_dish && r.price != null" class="dprice">¥{{ r.price }}</span>
                                </div>
                                <div v-if="r.is_dish && r.tags && r.tags.length" class="dtags">
                                    <span v-for="t in r.tags" :key="t">{{ t }}</span>
                                </div>
                            </div>
                        </article>
                    </div>
                </template>

                <div class="subhead">热门推荐<span>口碑越高越靠前</span></div>
                <div v-if="dish_rows.length" class="dishgrid">
                    <article v-for="d in dish_rows" :key="d.id" class="dishcard" role="button" tabindex="0" :aria-label="'查看：'+d.name" @click="go_dish(d)" @keydown.enter="go_dish(d)" @keydown.space.prevent="go_dish(d)">
                        <div class="dcover" :class="{ fallback: !d.img }">
                            <img v-if="d.img" :src="d.img" loading="lazy" alt="">
                            <span v-else class="fallback-char">{{ d.name.slice(0, 1) }}</span>
                        </div>
                        <div class="dbody">
                            <b class="dname">{{ d.name }}</b>
                            <div class="dsub">{{ d.sub }}</div>
                            <div class="dmeta">
                                <span class="dscore">★ {{ fmt_score(d.score) }}</span>
                                <span class="dcnt">{{ d.count ? d.count + ' 条' : '暂无点评' }}</span>
                                <span v-if="d.price != null" class="dprice">¥{{ d.price }}</span>
                            </div>
                            <div v-if="d.tags.length" class="dtags">
                                <span v-for="t in d.tags" :key="t">{{ t }}</span>
                            </div>
                        </div>
                    </article>
                </div>
                <div v-else-if="!dishes_loading" class="rec-empty">暂无热门菜品</div>
                <!-- 滚动到底哨兵：进入视口即自动加载下一页 -->
                <div ref="load_more_ref" class="load-sentinel" aria-hidden="true"></div>
                <div v-if="dish_rows.length" class="feed-end">
                    {{ dishes_loading ? '正在为你加载更多…' : (has_more ? '继续上滑，为你加载更多' : '已经到底啦') }}
                </div>
            </div>

            <!-- 2.2 榜单（完整内容：周期 + 三种榜 + 名次） -->
            <div v-show="tab === 'rank'">
                <div class="rank-controls">
                    <div class="cycle">
                        <span
                            v-for="c in CYCLES" :key="c.key"
                            :class="{ on: rank_cycle === c.key }" @click="set_cycle(c.key)"
                        >{{ c.label }}</span>
                    </div>
                    <div class="boards">
                        <span
                            v-for="(b, k) in BOARDS" :key="k"
                            :class="{ on: rank_board === k }" @click="set_board(k)"
                        >{{ b.name }}</span>
                    </div>
                </div>

                <div v-if="rank_loading" class="rec-empty">加载中…</div>
                <div v-else-if="rank_rows.length" class="rank-list">
                    <div class="rank-first" role="button" tabindex="0" :aria-label="'查看榜单第一：'+rank_rows[0].name" @click="go_station(rank_rows[0].id)" @keydown.enter="go_station(rank_rows[0].id)" @keydown.space.prevent="go_station(rank_rows[0].id)">
                        <span class="no gold">1</span>
                        <div class="r-pic rk-1">
                            <div class="r-cover">
                                <img v-if="rank_rows[0].cover" :src="rank_rows[0].cover" loading="lazy" alt="">
                                <span v-else class="fallback-char">{{ rank_rows[0].name.slice(0, 1) }}</span>
                            </div>
                        </div>
                        <div class="r-main">
                            <b>{{ rank_rows[0].name }}</b>
                            <div class="r-sub">{{ rank_rows[0].info }}</div>
                        </div>
                        <b class="r-score">{{ rank_rows[0].score }}</b>
                    </div>
                    <div v-for="(r, i) in rank_rest" :key="r.id" class="rank-row" role="button" tabindex="0" :aria-label="'查看：'+r.name" @click="go_station(r.id)" @keydown.enter="go_station(r.id)" @keydown.space.prevent="go_station(r.id)">
                        <span class="no" :class="no_cls(i + 2)">{{ i + 2 }}</span>
                        <div class="r-pic" :class="i + 2 <= 3 ? 'rk-' + (i + 2) : ''">
                            <div class="r-cover">
                                <img v-if="r.cover" :src="r.cover" loading="lazy" alt="">
                                <span v-else class="fallback-char">{{ r.name.slice(0, 1) }}</span>
                            </div>
                        </div>
                        <div class="r-main">
                            <b>{{ r.name }}</b>
                            <div class="r-sub">{{ r.info }}</div>
                        </div>
                        <b class="r-score">{{ r.score }}</b>
                    </div>
                </div>
                <div v-else class="rec-empty">该周期内暂无评价数据，换个月份或榜单看看</div>
            </div>
        </div>
    </div>
</template>

<script setup>
/**
 * 首页：场景四格 → 推荐区（右上角「菜品 / 榜单」切换）
 * 菜品：为你推荐（前 6 个，真实推荐接口）+ 热门推荐（固定 6 个）
 * 榜单：日/周/月/总 × 人气/口碑/点赞，首页直接展示完整榜单（已取消独立榜单页）
 * 数据：recommendations() / rankings() / api_content.dishes({ sort: 'hot' })；无数据时展示空态
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api_content } from '../api';
import { fmt_score, cover_url } from '../utils/format';

const router = useRouter();

// 场景四格：type 对应后端 canteens.type（0 校内食堂 / 1 永嘉天地 / 2 学生街 / 3 校外周边）
const SCENES = [
    { type: 0, img: '/assets/icons/scene-canteen.png', label: '校内食堂' },
    { type: 3, img: '/assets/icons/scene-waimai.png', label: '校外周边' },
    { type: 2, img: '/assets/icons/scene-sichu.png', label: '学生街' },
    { type: 1, img: '/assets/icons/scene-mall.png', label: '永嘉天地' },
];

/** 当前栏目：dish 菜品 / rank 榜单 */
const tab = ref('dish');

/* ================= 菜品：为你推荐 + 热门推荐 ================= */

/** 为你推荐：推荐接口前 6 个（档口，点击进档口详情） */
const rec_rows = ref([]);

// 热门菜品：每页 6 个（一行排满），滚动到底自动追加下一页
const HOT_SIZE = 6;
const dish_rows = ref([]);
const dishes_loading = ref(false);
const dish_page = ref(1);
const has_more = ref(true);
const load_more_ref = ref(null);
let load_observer = null;

// 为你推荐固定补足 6 张：登录后的个性化推荐可能不足 6 条（且已过滤掉无实拍的分类插画），
// 用「热门推荐」里的菜品补位，避免出现「这里 5 个、那里 6 个」的布局不一致
const rec_display = computed(() => {
    const out = [...rec_rows.value];
    const used = new Set(out.map((x) => x.img).filter(Boolean));
    for (const d of dish_rows.value) {
        if (out.length >= 6) break;
        if (out.some((x) => x.name === d.name)) continue;
        // 补位卡片不能和已展示的卡片用同一张图，否则会出现"两张一样"的错觉
        if (d.img && used.has(d.img)) continue;
        if (d.img) used.add(d.img);
        out.push({ ...d, is_dish: true });
    }
    return out;
});

/** 推荐接口行 → 卡片模型 */
async function load_recs() {
    try {
        const data = await api_content.recommendations();
        // 只展示有实拍封面的推荐：preset: 开头是分类插画（如校内档口暂无实拍），
        // 与真实照片混排会显得"内容不对应"，这里直接跳过；若全被过滤则回退原始列表
        const rows = (data.forYou || []);
        const picked = rows.filter((r) => r.cover && !String(r.cover).startsWith('preset:'));
        const use = picked.length ? picked : rows;
        rec_rows.value = use.slice(0, 6).map((r) => ({
            id: r.subjectId,
            name: r.name || '',
            sub: r.reason || r.subtitle || '',
            score: r.avgScore || 0,
            count: Number(r.reviewCount) || 0,
            img: r.cover ? cover_url(r.cover) : '',
        }));
    } catch {
        rec_rows.value = [];
    }
}

/**
 * 把接口菜品行映射成卡片模型（封面缺省走首字兜底；标签最多 2 个保证窄卡不换行过高）
 * @param {Object} d
 */
function map_dish(d) {
    const sub = [d.station_name, d.canteen_name !== d.station_name ? d.canteen_name : '']
        .filter(Boolean).join(' · ');
    return {
        id: d.id,
        name: d.name || '',
        sub,
        score: d.rating_avg || 0,
        count: Number(d.review_count) || 0,
        price: d.price === null || d.price === undefined ? null : d.price,
        reco: Number(d.isRecommended) === 1,
        tags: String(d.taste_tags || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 2),
        img: d.cover_object_key ? cover_url(d.cover_object_key) : '',
    };
}

/**
 * 加载热门菜品：sort=hot 按真实点评数排序，每页 6 个
 * reset=true 重取第一页并清空；否则按当前页码追加（滚动到底时调用）
 */
async function load_dishes(reset = false) {
    if (dishes_loading.value) return;
    if (reset) {
        dish_page.value = 1;
        has_more.value = true;
    } else if (!has_more.value) return;
    dishes_loading.value = true;
    try {
        const data = await api_content.dishes({ sort: 'hot', page: dish_page.value, pageSize: HOT_SIZE });
        const list = Array.isArray(data) ? data : (data.list || []);
        const rows = list.slice(0, HOT_SIZE).map(map_dish);
        // 按 id 去重：分页边界偶发重复时不产生重复卡片
        const seen = new Set(reset ? [] : dish_rows.value.map((d) => d.id));
        const fresh = rows.filter((d) => !seen.has(d.id));
        dish_rows.value = reset ? fresh : dish_rows.value.concat(fresh);
        const total = Array.isArray(data) ? null : Number(data.total);
        has_more.value = rows.length >= HOT_SIZE && (total == null || dish_rows.value.length < total);
        if (rows.length) dish_page.value += 1;
    } catch {
        if (reset) dish_rows.value = [];
        has_more.value = false;
    } finally {
        dishes_loading.value = false;
        // 追加后底部压力不足一屏时继续补页（IntersectionObserver 只在相交变化时回调）
        const el = load_more_ref.value;
        if (has_more.value && el) {
            requestAnimationFrame(() => {
                if (el.getBoundingClientRect().top <= window.innerHeight + 200) load_dishes();
            });
        }
    }
}

/* ================= 榜单：日/周/月/总 × 人气/口碑/点赞 ================= */

/** 三榜配置：dim 与后端 /rankings 口径一致 */
const BOARDS = {
    hot: { name: '人气榜', dim: 'hot' },
    score: { name: '口碑榜', dim: 'score' },
    like: { name: '点赞榜', dim: 'like' },
};

/** 周期：日 / 周 / 月 / 总（对应后端 period） */
const CYCLES = [
    { key: 'day', label: '日' },
    { key: 'week', label: '周' },
    { key: 'month', label: '月' },
    { key: 'all', label: '总' },
];

const rank_board = ref('hot');
const rank_cycle = ref('week');
const rank_rows = ref([]);
const rank_loading = ref(false);
const rank_rest = computed(() => rank_rows.value.slice(1));

/** 榜单接口行 → 展示结构（分数列随榜口径：热度条数 / 均分 / 获赞数） */
function map_rank_row(r) {
    const dim = BOARDS[rank_board.value].dim;
    return {
        id: r.id,
        name: r.name,
        info: `${r.canteenName} · ${r.category} · 均分 ${fmt_score(r.ratingAvg)} · ${r.reviewCount} 条评价`,
        score: dim === 'score' ? fmt_score(r.ratingAvg) : dim === 'like' ? `${r.likeCount}` : `${r.reviewCount}`,
        cover: r.coverObjectKey ? cover_url(r.coverObjectKey) : '',
    };
}

/** 拉取当前榜单（周期 + 维度）；失败置空走空态 */
async function load_rank() {
    rank_loading.value = true;
    try {
        const list = await api_content.rankings({
            period: rank_cycle.value,
            dim: BOARDS[rank_board.value].dim,
            limit: 10,
        });
        rank_rows.value = (list || []).map(map_rank_row);
    } catch {
        rank_rows.value = [];
    } finally {
        rank_loading.value = false;
    }
}

/** 切换栏目：首次进榜单才取数（菜品流保持已加载数据） */
function set_tab(t) {
    if (tab.value === t) return;
    tab.value = t;
    if (t === 'rank' && !rank_rows.value.length && !rank_loading.value) load_rank();
}

/** 切换周期 */
function set_cycle(c) {
    if (rank_cycle.value === c) return;
    rank_cycle.value = c;
    load_rank();
}

/** 切换榜单 */
function set_board(k) {
    if (rank_board.value === k) return;
    rank_board.value = k;
    load_rank();
}

/** 名次配色：1 金 2 银 3 铜，其余默认 */
function no_cls(n) {
    return n === 1 ? 'gold' : n === 2 ? 'silver' : n === 3 ? 'bronze' : '';
}

/* ================= 跳转 ================= */

/** 菜品卡 → 菜品详情 */
function go_dish(d) {
    router.push(`/dish/${d.id}`);
}

/** 榜单行 / 推荐卡 → 档口详情 */
function go_station(id) {
    router.push(`/station/${id}`);
}

onMounted(() => {
    load_recs();
    load_dishes(true);
    // 底部哨兵进入视口（滚动到底 / 首屏不足一屏）即自动加载下一页
    if (typeof IntersectionObserver !== 'undefined' && load_more_ref.value) {
        load_observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) load_dishes();
        }, { rootMargin: '200px 0px' });
        load_observer.observe(load_more_ref.value);
    }
});

onBeforeUnmount(() => {
    if (load_observer) load_observer.disconnect();
});
</script>

<style scoped>
/* ===== 场景四格：整体一张奶油卡片，内嵌边缘（顶部高光 + 底部内阴影 + 细描边） ===== */
.scence {
    display: flex;
    justify-content: space-around;
    margin-top: var(--sp-4);
    padding: var(--sp-4) var(--sp-2) var(--sp-3);
    background: var(--paper);
    border: 1px solid rgba(201, 138, 30, .12);
    border-radius: var(--radius-16);
    box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 1),
        inset 0 0 0 1px rgba(255, 255, 255, .55),
        inset 0 -3px 6px rgba(190, 150, 100, .07),
        0 2px 10px rgba(140, 110, 60, .05);
}
.scene-card { text-align: center; cursor: pointer; }
.scene-card .simg {
    width: 64px;
    height: 64px;
    margin: 0 auto;
    border-radius: var(--radius-sm);
    /* 暖琥珀底，让四个入口从灰调里跳出来，和下面菜品卡同一色系 */
    background: linear-gradient(180deg, #FDF3DC, #F5E3BC);
    border: 1px solid rgba(201, 138, 30, .22);
    box-shadow: 0 2px 6px rgba(140, 110, 60, .10);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.scene-card:hover .simg { transform: translateY(-2px); }
/* 移动端触摸反馈：按下时轻微缩放，替代 hover */
.scene-card:active .simg { transform: scale(.94); box-shadow: 0 1px 3px rgba(140, 110, 60, .10); }
.scene-card .simg img { width: 52px; height: 52px; object-fit: contain; }
.scene-card .t { font-size: var(--text-sm); margin-top: var(--sp-2); font-weight: 700; }

/* ===== 推荐区：标题 + 右上角「菜品 / 榜单」分段切换 ===== */
.feed { margin-top: var(--sp-4); }
.feed-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
.feed-head b { font-size: var(--text-base); font-weight: 700; }
.seg {
    display: flex; padding: var(--sp-hair);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
}
.seg span {
    font-size: var(--text-xs); line-height: var(--leading-xs);
    padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-pill);
    color: var(--ink-2); cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.seg span.on { background: var(--brand); color: var(--paper); font-weight: 700; }
.subhead {
    display: flex; align-items: baseline; gap: var(--sp-2);
    padding: var(--sp-3) 0 0;
    font-size: var(--text-xs); font-weight: 700;
}
.subhead span { font-size: var(--text-xs); font-weight: 400; color: var(--ink-2); }
.rec-empty { text-align: center; color: var(--ink-2); font-size: var(--text-xs); padding: var(--sp-4) 0; }
/* 滚动加载：哨兵无高度，状态文案保持轻量不抢视觉 */
.load-sentinel { height: 1px; }
.feed-end { padding: var(--sp-4) 0 var(--sp-1); text-align: center; color: var(--ink-2); font-size: var(--text-xs); }

/* ===== 菜品卡：2~6 列自适应 ===== */
.dishgrid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--sp-3);
    margin-top: var(--sp-2);
    padding-bottom: var(--sp-1);
}
.dishcard {
    background: var(--paper);
    border-radius: var(--radius-12);
    overflow: hidden;
    box-shadow: var(--shadow-soft);
    cursor: pointer;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.dishcard:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(140, 110, 60, .12); }
.dcover { position: relative; aspect-ratio: 4 / 3; overflow: hidden; background: linear-gradient(135deg, #FDF6E6, #F6E9CB); }
.dcover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.dcover .fallback-char {
    width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center;
    font-size: var(--text-2xl); color: var(--ink-3); font-weight: 800;
}
.dbody { padding: var(--sp-2) var(--sp-3) var(--sp-3); }
.dname {
    display: block; font-size: var(--text-xs); font-weight: 700; line-height: var(--leading-xs);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dsub { margin-top: var(--sp-1); font-size: var(--text-xs); color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dmeta { display: flex; align-items: baseline; gap: var(--sp-2); margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); }
.dscore { color: var(--star); font-weight: 800; font-size: var(--text-xs); }
.dcnt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dprice { margin-left: auto; color: var(--brand-dark); font-weight: 800; font-size: var(--text-xs); }
.dtags { display: flex; gap: var(--sp-1); margin-top: var(--sp-2); overflow: hidden; }
.dtags span {
    padding: 1px var(--sp-2); border-radius: var(--radius-4);
    background: var(--brand-light); color: var(--ink-3);
    font-size: var(--text-xs); white-space: nowrap;
}
@media (max-width: 340px) {
    .dishgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* ===== 榜单：周期 + 三榜 + 名次列表（紧凑版，首页内完整展示） ===== */
.rank-controls {
    display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap;
    margin: var(--sp-3) 0 var(--sp-2);
}
.cycle {
    display: flex; padding: var(--sp-hair);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
}
.cycle span {
    font-size: var(--text-xs); padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-pill);
    color: var(--ink-2); cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.cycle span.on { background: var(--brand); color: var(--paper); font-weight: 700; }
.boards { display: flex; gap: var(--sp-2); margin-left: auto; }
.boards span {
    font-size: var(--text-xs); padding: var(--sp-1) var(--sp-3);
    background: var(--paper); border: 1px solid var(--line);
    border-radius: var(--radius-pill); color: var(--ink-2); cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.boards span.on { background: var(--brand-light); border-color: var(--brand); color: var(--brand-dark); font-weight: 700; }
.rank-list {
    background: var(--paper);
    border-radius: var(--radius-12);
    box-shadow: var(--shadow-soft);
    padding: var(--sp-hair) var(--sp-3);
}
.rank-first { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) 0; cursor: pointer; }
.r-pic { position: relative; width: 40px; height: 40px; flex-shrink: 0; }
.r-cover {
    width: 100%; height: 100%;
    border-radius: var(--radius-12);
    overflow: hidden;
    background: linear-gradient(135deg, #FDF6E6, #F6E9CB);
    border: 1px solid rgba(201, 138, 30, .10);
    box-sizing: border-box;
}
/* 前三名专属外框：金 / 银 / 铜实心描边 + 同色光晕 */
.r-pic.rk-1 .r-cover { border: 2px solid #D9A62E; border-radius: var(--radius-12); box-shadow: 0 0 0 2px rgba(217, 166, 46, .18); }
.r-pic.rk-2 .r-cover { border: 2px solid #B9B2A3; border-radius: var(--radius-12); box-shadow: 0 0 0 2px rgba(185, 178, 163, .20); }
.r-pic.rk-3 .r-cover { border: 2px solid #BE8253; border-radius: var(--radius-12); box-shadow: 0 0 0 2px rgba(190, 130, 83, .18); }
.r-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.r-cover .fallback-char {
    width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center;
    font-size: var(--text-base); color: var(--ink-3); font-weight: 800;
}
.r-main { flex: 1; min-width: 0; }
.r-main b {
    display: block; font-size: var(--text-xs); font-weight: 700;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.r-sub {
    margin-top: var(--sp-hair); font-size: var(--text-xs); color: var(--ink-2);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.r-score { font-size: var(--text-sm); font-weight: 800; color: var(--star); flex-shrink: 0; }
.rank-row {
    display: flex; align-items: center; gap: var(--sp-3);
    padding: var(--sp-3) 0;
    border-top: 1px dashed var(--line);
    cursor: pointer;
}
.rank-row:hover b { color: var(--brand-dark); }
.no {
    width: 18px; flex-shrink: 0;
    text-align: center; font-size: var(--text-xs); font-weight: 800; color: var(--ink-3);
}
.no.gold { color: #B8861E; }
.no.silver { color: #8C8577; }
.no.bronze { color: #A9714A; }

/* ===== 桌面适配（≥769）：设计语言与移动端同源 ===== */
@media (min-width: 769px) {
    /* 场景卡：居中收窄避免大屏稀疏拉伸（顶部与导航栏留白） */
    .scence { max-width: 560px; margin: var(--sp-5) auto 0; padding: var(--sp-4) var(--sp-3) var(--sp-4); }

    .feed { margin-top: var(--sp-4); }
    /* 桌面端固定 6 列：为你推荐 / 热门推荐均一行 6 个，不因宽度变化掉行 */
    .dishgrid { gap: var(--sp-3); grid-template-columns: repeat(6, minmax(0, 1fr)); }
    .subhead { font-size: var(--text-sm); }
}

/* ===== 移动端榜单控件：周期、三榜各占一行铺满，按钮平分宽度 =====
   放在文件末尾，避免被上面的 .boards{margin-left:auto} 等同名规则覆盖 */
@media (max-width: 768px) {
    .rank-controls { flex-direction: column; align-items: stretch; gap: var(--sp-2); }
    .boards { margin-left: 0; width: 100%; }
    .cycle span, .boards span { flex: 1; text-align: center; }
}
</style>
