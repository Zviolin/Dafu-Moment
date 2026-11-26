<template>
    <div class="page-wrap" v-if="data">
        <!-- 菜品详情（暖纸奶油风，与档口详情同版式）：顶栏 → 封面 → 信息 → 互动行 → 综合分与维度 → 相关评价 -->
        <!-- 顶部栏：返回 + 居中标题 -->
        <div class="topbar">
            <span class="icircle" @click="$router.back()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="topbar-title">{{ data.dish.name }}</b>
            <span class="topbar-hold"></span>
        </div>

        <!-- 封面图（无实拍时淡纸底 + 首字占位） -->
        <div class="hero-img img-fallback">
            <img v-if="cover" :src="cover" alt="菜品图片" />
            <span v-else class="big-char">{{ data.dish.name.slice(0, 1) }}</span>
        </div>

        <!-- 信息区：所属档口 / 价格 / 忌口食材标签 chips -->
        <div class="info">
            <div class="crumb">
                <router-link :to="`/canteen/${data.dish.canteen_id}`">{{ data.dish.canteen_name }}</router-link>
                <span class="crumb-sep">/</span>
                <router-link :to="`/station/${data.dish.station_id}`">{{ data.dish.station_name }} ›</router-link>
            </div>
            <h1 class="info-name">{{ data.dish.name }}</h1>
            <div class="price-row">
                <span class="price score-num"><i>¥</i>{{ data.dish.price }}<em>/份</em></span>
                <span v-if="summary && summary.review_count > 0" class="score-line">
                    <img v-if="score_bun(summary.rating_avg)" class="mini-bun" :src="score_bun(summary.rating_avg)" alt="" />
                    <b class="star-text score-num">{{ fmt_score(summary.rating_avg) }}</b>
                    <span class="muted">{{ summary.review_count }} 人评</span>
                </span>
            </div>
            <div class="chip-row">
                <span v-for="t in taste_list" :key="t" class="chip">{{ t }}</span>
                <span v-for="t in taboo_list" :key="t" class="chip">可做{{ t }}</span>
            </div>
        </div>

        <!-- 互动行：想吃 / 吃过 / 打卡 / 收藏（已收藏再次点击即取消，可重新收藏） -->
        <div class="duo">
            <button class="duo-btn want" @click="set_want">
                <img src="/assets/icons/icon-want.png" alt="" />{{ fav === 0 ? '已想吃' : '想吃' }}
            </button>
            <button class="duo-btn ate" @click="go_publish(0)">
                <img src="/assets/icons/icon-eaten.png" alt="" />吃过
            </button>
            <button class="duo-btn check" :class="{ done: checkin_done }" :disabled="checkin_loading || checkin_done" @click="do_checkin">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="16" rx="3" /><path d="M8 3v4M16 3v4M3.5 10h17" /><path d="M9.5 15.5l2 2 3.5-3.5" /></svg>
                {{ checkin_done ? '已打卡' : '打卡' }}
            </button>
            <button class="duo-btn mark" :class="{ on: fav !== null }" @click="on_fav_click">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5h11a0.5 0.5 0 0 1 0.5 0.5v14.5l-6-4-6 4V5a0.5 0.5 0 0 1 0.5-0.5z" /></svg>
                {{ fav !== null ? '已收藏' : '收藏' }}
            </button>
        </div>

        <!-- 分组选择弹层：仅在未收藏时打开，点组即收藏（已收藏再点按钮直接取消） -->
        <fav-group-picker v-model="picker_on" :current="fav" @confirm="set_group" />

        <!-- 综合分 + 分维得分（动态维度，堂食含排队体验、不含配送速度） -->
        <template v-if="summary && summary.review_count > 0">
            <div class="sec"><b>评分与维度</b><span>{{ summary.review_count }} 人评均分</span></div>
            <div class="score-zone card">
                <div class="score-side">
                    <img v-if="score_bun(summary.rating_avg)" class="score-bun" :src="score_bun(summary.rating_avg)" alt="" />
                    <b class="big-avg score-num">{{ fmt_score(summary.rating_avg) }}</b>
                </div>
                <div class="dim-side">
                    <div v-for="d in dim_rows" :key="d.key" class="dim-row">
                        <span class="dim-name">{{ d.name }}</span>
                        <span class="dim-track"><span class="dim-bar" :style="{ width: (d.avg / 5) * 100 + '%' }"></span></span>
                        <span class="dim-val score-num">{{ d.avg.toFixed(1) }}</span>
                    </div>
                </div>
            </div>
            <!-- 大家都在说：评价标签云（保留原 tag_cloud 接线） -->
            <div v-if="tag_cloud.length" class="cloud-zone card">
                <div class="cloud-title">大家都在说</div>
                <div class="cloud-row">
                    <span v-for="t in tag_cloud" :key="t.tag" class="chip">{{ t.tag }} ×{{ t.c }}</span>
                </div>
            </div>
        </template>

        <!-- 相关评价：写评价 → 发布页（预选菜品） -->
        <div class="sec">
            <b>同学评价（{{ review_total }}）</b>
            <button class="write-btn" @click="go_publish(0)">＋ 写评价</button>
        </div>
        <div class="sort-tabs" v-if="review_total > 0">
            <span class="sort-tab" :class="{ on: sort === 'hot' }" @click="set_sort('hot')">最热</span>
            <span class="sort-tab" :class="{ on: sort === 'new' }" @click="set_sort('new')">最新</span>
        </div>
        <div v-for="r in reviews" :key="r.id" class="revcard card fade-up">
            <div class="rev-head">
                <user-avatar
                    :anon="r.isAnonymous"
                    :user="{ id: r.userId, nickname: r.nickname, avatar: r.avatar, avatar_object_key: r.avatar_object_key }"
                    :size="34" class="rev-av"
                />
                <div class="rev-who">
                    <div class="rev-name">
                        <b>{{ r.nickname }}</b>
                        <span v-if="r.isAnonymous" class="chip">匿名</span>
                    </div>
                    <div class="rev-dims" v-if="review_dims(r).length">
                        <span v-for="d in review_dims(r)" :key="d.name" class="rev-dim">{{ d.name }} <i class="score-num">{{ d.value }}</i></span>
                    </div>
                </div>
                <img v-if="score_bun(r.overallScore)" class="rev-bun" :src="score_bun(r.overallScore)" alt="总分" />
            </div>
            <p class="rev-body" :class="{ open: expanded[r.id] }">{{ r.content }}</p>
            <button v-if="is_long_review(r)" class="rev-more" @click="toggle_expand(r.id)">
                {{ expanded[r.id] ? '收起' : '展开全文' }}
            </button>
            <div v-if="r.images && r.images.length" class="rev-imgs">
                <img v-for="k in r.images" :key="k" :src="cover_url(k)" loading="lazy" alt="" />
            </div>
            <div class="rev-foot">
                <span class="rev-time">{{ time_ago(r.createdAt) }}</span>
                <span class="rev-tags">
                    <span v-for="t in r.tags" :key="t" class="chip">{{ t }}</span>
                </span>
                <span class="rev-ops">
                    <button class="rev-like" :class="{ on: r.liked }" @click="do_like(r)">
                        <img src="/assets/icons/icon-like.png" alt="赞" /><span class="score-num">{{ r.likeCount }}</span>
                    </button>
                    <router-link class="rev-report" :to="`/report?subjectType=0&subjectId=${r.id}`">举报</router-link>
                </span>
            </div>
        </div>
        <div v-if="reviews.length === 0" class="empty-tip">
            还没有人评价
            <button class="write-btn" @click="go_publish(0)">写第一条</button>
        </div>
        <div class="pager" v-if="review_total > 20">
            <el-pagination layout="prev, pager, next" :total="review_total" :page-size="20" v-model:current-page="page" @current-change="load_reviews" />
        </div>
    </div>
</template>

<script setup>
/**
 * 菜品详情（暖纸奶油风改版）：
 * 封面 → 所属档口/价格/忌口标签 → 想吃/吃过/收藏 → 综合分与分维得分（包子插画）→ 相关评价（点赞/举报）
 * 保留原有 dish_detail / dimensions / favorite / review 接线与业务方法
 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_content, api_review, api_favorite, api_checkin } from '../api';
import { useAuthStore } from '../stores/auth';
import { time_ago, fmt_score, cover_url } from '../utils/format';
import UserAvatar from '../components/user-avatar.vue';
import FavGroupPicker from '../components/fav-group-picker.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const data = ref(null);
const reviews = ref([]);
const review_total = ref(0);
const sort = ref('hot');
const page = ref(1);
// 长点评展开态（id → true），列表默认截断 3 行，一屏可放下更多评价
const expanded = ref({});

/**
 * 是否长点评：超过 3 行容量或含换行时给出展开入口
 * @param {Object} r
 */
function is_long_review(r) {
    const s = r.content || '';
    return s.length > 72 || s.includes('\n');
}

/**
 * 展开 / 收起单条长点评
 * @param {number} id
 */
function toggle_expand(id) {
    expanded.value = { ...expanded.value, [id]: !expanded.value[id] };
}
// 收藏状态（T-09 分组化）：null 未收藏；0 想吃 / 1 常吃 / 2 自定义（listType）
const fav = ref(null);
// 分组选择弹层
const picker_on = ref(false);
// 维度配置（按菜品所属点位类型动态拉取）
const dims = ref([]);
// 商家打卡（一键）：今日是否已打卡 / 请求中
const checkin_done = ref(false);
const checkin_loading = ref(false);

const cover = computed(() => {
    if (data.value.dish.cover_object_key) return cover_url(data.value.dish.cover_object_key);
    if (data.value.fallbackCover) return cover_url(data.value.fallbackCover);
    return '';
});
const summary = computed(() => data.value.summary);
const taste_list = computed(() => (data.value.dish.taste_tags || '').split(',').filter(Boolean));
const taboo_list = computed(() => (data.value.dish.taboo_tags || '').split(',').filter(Boolean));
const tag_cloud = computed(() => data.value.tags || []);

/**
 * 各维度均分（dim_sums[key] ÷ review_count），均分为 0 的维度不展示
 */
const dim_rows = computed(() => {
    if (!summary.value || !summary.value.review_count) return [];
    return dims.value
        .map((d) => ({ key: d.key, name: d.name, avg: (summary.value.dim_sums?.[d.key] || 0) / summary.value.review_count }))
        .filter((d) => d.avg > 0);
});

/**
 * 分数 → 星级包子插画：按分值取整档（如 4.5 分显示 s5），无分返回空串
 * @param {number|string} v
 */
function score_bun(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '';
    const lvl = Math.min(5, Math.max(1, Math.round(n)));
    return `/assets/stars/s${lvl}.png`;
}

/**
 * 单条评价的维度小分：dimensionScores 按维度配置展开（未打分的维度不显示）
 * @param {Object} r
 */
function review_dims(r) {
    return dims.value
        .map((d) => ({ name: d.name, value: Number(r.dimensionScores?.[d.key]) || 0 }))
        .filter((d) => d.value > 0)
        .map((d) => ({ ...d, value: d.value.toFixed(1) }));
}

/**
 * 加载评价列表
 */
async function load_reviews() {
    const res = await api_review.list({ subjectType: 0, subjectId: route.params.id, sort: sort.value, page: page.value });
    reviews.value = res.list;
    review_total.value = res.total;
}

/**
 * 排序切换
 * @param {string} s
 */
function set_sort(s) {
    sort.value = s;
    page.value = 1;
    load_reviews();
}

/**
 * 点赞 / 取消赞 toggle（未登录跳登录，回跳当前页）
 * @param {Object} r
 */
async function do_like(r) {
    if (!auth.is_login) {
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    try {
        const d = await api_review.like(r.id);
        r.liked = !!d.liked;
        r.likeCount = Number(d.likeCount) || 0;
    } catch { /* 拦截器已提示 */ }
}

// 分组名（listType → 展示名）
const GROUP_NAME = { 0: '想吃', 1: '常吃', 2: '自定义' };

/**
 * 想吃快捷收藏 toggle（未登录跳登录）：一键进「想吃」，取消走 DELETE /favorites/:type/:id；
 * 对象已在他组时点「想吃」= 改组到想吃（后端 upsert，T-09 契约）
 */
async function set_want() {
    if (!auth.is_login) {
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    const id = Number(route.params.id);
    if (fav.value === 0) {
        await api_favorite.remove(0, id);
        fav.value = null;
        ElMessage.success('已取消想吃');
    } else {
        await api_favorite.set({ subjectType: 0, subjectId: id, listType: 0 });
        fav.value = 0;
        ElMessage.success('已加入「想吃」');
    }
}

/**
 * 收藏按钮：未收藏 → 选组收藏；已收藏 → 再次点击直接取消（可重新收藏）
 */
function on_fav_click() {
    if (!auth.is_login) {
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    if (fav.value !== null) {
        unset_fav();
        return;
    }
    picker_on.value = true;
}

/**
 * 选组确认：收藏 / 移动分组（upsert，重复收藏不重复创建）
 * @param {number|Object} p - 0 想吃 / 1 常吃，或 {listType:2, groupId, label} 自定义分组
 */
async function set_group(p) {
    const prev = fav.value;
    const listType = typeof p === 'object' ? Number(p.listType) : Number(p);
    const groupId = typeof p === 'object' ? p.groupId : null;
    const label = typeof p === 'object' ? p.label : GROUP_NAME[listType];
    try {
        await api_favorite.set({
            subjectType: 0, subjectId: Number(route.params.id), listType,
            ...(groupId ? { groupId } : {}),
        });
    } catch {
        return; // 拦截器已提示，状态不前移
    }
    fav.value = listType;
    ElMessage.success(prev === null ? `已加入「${label}」` : `已移到「${label}」`);
}

/**
 * 取消收藏（弹层入口）
 */
async function unset_fav() {
    try {
        await api_favorite.remove(0, Number(route.params.id));
    } catch {
        return;
    }
    fav.value = null;
    ElMessage.success('已取消收藏');
}

/**
 * 去发布
 * @param {number} subjectType
 */
function go_publish(subjectType) {
    if (!auth.is_login) {
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    router.push({ path: '/publish', query: { type: subjectType, id: route.params.id } });
}

/**
 * 商家一键打卡：传菜品 id，后端反查所属档口/点位；当天同店重复按「今日已打卡」处理
 */
async function do_checkin() {
    if (!auth.is_login) {
        ElMessage.info('登录后才能打卡');
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    if (checkin_done.value || checkin_loading.value) return;
    checkin_loading.value = true;
    try {
        await api_checkin.create({ dishId: Number(route.params.id) });
        checkin_done.value = true;
        ElMessage.success('打卡成功，已记录到「我的打卡」');
    } catch (e) {
        if (e?.response?.status === 409) {
            checkin_done.value = true;
            ElMessage.info('今天已经在这家店打过卡啦');
        }
    } finally {
        checkin_loading.value = false;
    }
}

/**
 * 回显今日打卡态：本人打卡记录按菜品所属点位（canteen_id）匹配
 * @param {number} canteenId
 */
async function load_checkin_state(canteenId) {
    if (!auth.is_login || !canteenId) return;
    const d = await api_checkin.list({ page: 1, size: 20 }).catch(() => null);
    // 用本地日期字符串比对，兼容 DATE 序列化成 ISO 时的时区偏移
    const today = new Date().toDateString();
    checkin_done.value = !!d?.list?.some(
        (x) => new Date(x.checkinDate).toDateString() === today && Number(x.canteenId) === Number(canteenId)
    );
}

onMounted(async () => {
    const id = Number(route.params.id);
    data.value = await api_content.dish_detail(id);
    // 维度配置：按菜品所属点位类型拉取
    dims.value = await api_content.dimensions(data.value.dish.canteen_type);
    await load_checkin_state(data.value.dish.canteen_id);
    await load_reviews();
    // 收藏初始态：单对象 status 接口（不再整表拉取比对）
    if (auth.is_login) {
        const st = await api_favorite.status(0, id).catch(() => null);
        // T-09 契约就绪后 status 返回所属组（listType），未返回前默认按「想吃」展示
        fav.value = st && st.favored ? Number(st.listType ?? st.list_type ?? 0) : null;
    }
});
</script>

<style scoped>
/* 顶部栏：返回 + 居中标题 */
.topbar {
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding: var(--sp-2) 0;
    color: var(--ink);
}
.topbar-title {
    flex: 1;
    text-align: center;
    font-size: var(--text-base);
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.topbar-hold { width: 40px; flex-shrink: 0; }
/* 封面：无框圆角卡 + 弥散阴影 */
.hero-img {
    height: 210px;
    border-radius: var(--radius);
    overflow: hidden;
    box-shadow: var(--shadow-soft);
    font-size: var(--text-display-2);
    background: var(--paper);
}
.hero-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
.big-char { font-size: var(--text-display-3); opacity: 0.7; }
/* 信息区 */
.info { padding: var(--sp-4) var(--sp-hair) 0; }
.crumb { font-size: var(--text-xs); color: var(--ink-2); }
.crumb a { color: var(--brand); text-decoration: none; }
.crumb a:hover { color: var(--brand-dark); }
.crumb-sep { margin: 0 var(--sp-2); }
.info-name { margin: var(--sp-2) 0 0; font-size: var(--text-lg); font-weight: 800; }
.price-row { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-3); flex-wrap: wrap; }
.price { color: var(--brand); font-size: var(--text-xl); font-weight: 800; }
.price i { font-style: normal; font-size: var(--text-sm); margin-right: 1px; }
.price em { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; margin-left: var(--sp-hair); }
.score-line { display: inline-flex; align-items: center; gap: var(--sp-2); }
.mini-bun { width: 26px; height: 26px; object-fit: contain; }
.star-text { color: var(--star); font-size: var(--text-base); }
.muted { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.chip-row { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-3); }
/* 互动行：想吃（墨底）/ 吃过（卡面）/ 收藏（卡面，激活时标签底） */
.duo { display: flex; gap: var(--sp-2); margin-top: var(--sp-4); }
.duo-btn {
    flex: 1;
    height: var(--control-height-md);
    padding: 0 var(--sp-hair);
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-1);
    font-size: var(--text-xs);
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    font-family: inherit;
}
.duo-btn img, .duo-btn svg { width: var(--icon-sm); height: var(--icon-sm); object-fit: contain; flex-shrink: 0; }
.duo-btn.want { background: var(--ink); color: var(--paper); border: none; }
.duo-btn.want img { filter: brightness(0) invert(1); }
.duo-btn.ate { background: var(--paper); color: var(--ink); border: 1px solid var(--line); box-shadow: var(--shadow-soft); }
.duo-btn.check { background: var(--brand-light); color: var(--brand-dark); border: none; }
.duo-btn.check.done { background: #EDE4CE; color: var(--ink-2); }
.duo-btn.check:disabled { cursor: default; opacity: .9; }
.duo-btn.mark { background: var(--paper); color: var(--ink); border: 1px solid var(--line); box-shadow: var(--shadow-soft); }
.duo-btn.mark.on { background: var(--brand-light); color: var(--brand-dark); border-color: var(--line); }
/* 评分与维度 */
.score-zone { display: flex; gap: var(--sp-5); align-items: center; }
.score-side { display: flex; flex-direction: column; align-items: center; gap: var(--sp-1); flex-shrink: 0; min-width: 72px; }
.score-bun { width: 44px; height: 44px; object-fit: contain; }
.big-avg { font-size: var(--text-xl); color: var(--star); }
.dim-side { flex: 1; display: flex; flex-direction: column; gap: var(--sp-3); }
.dim-row { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--text-xs); }
.dim-name { width: 58px; color: var(--ink-2); flex-shrink: 0; }
.dim-track { flex: 1; height: 8px; background: var(--line); border-radius: var(--radius-4); overflow: hidden; }
.dim-bar { display: block; height: 100%; background: var(--brand); border-radius: var(--radius-4); }
.dim-val { color: var(--star); width: 28px; text-align: right; }
/* 标签云 */
.cloud-zone { margin-top: var(--sp-3); }
.cloud-title { font-size: var(--text-sm); font-weight: 700; margin-bottom: var(--sp-3); }
.cloud-row { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
/* 评价区 */
.write-btn {
    border: 0; border-radius: var(--radius-pill);
    background: var(--brand); color: var(--paper);
    font-size: var(--text-xs); font-weight: 700;
    padding: var(--sp-2) var(--sp-4); cursor: pointer;
}
.write-btn:hover { filter: brightness(1.06); }
.sort-tabs { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.sort-tab {
    font-size: var(--text-xs);
    padding: var(--sp-1) var(--sp-3);
    border-radius: var(--radius-sm);
    background: var(--brand-light);
    color: var(--ink-3);
    font-weight: 600;
    cursor: pointer;
    border: none;
    font-family: inherit;
}
.sort-tab.on { background: var(--ink); color: var(--paper); }
.revcard { margin-bottom: var(--sp-2); padding: var(--sp-3) var(--sp-3); }
.rev-head { display: flex; gap: var(--sp-2); align-items: flex-start; }
.rev-av { width: 28px; height: 28px; border-radius: var(--radius-circle); }
.rev-who { flex: 1; min-width: 0; }
.rev-name { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); flex-wrap: wrap; }
.rev-dims { display: flex; gap: var(--sp-2); margin-top: var(--sp-hair); flex-wrap: wrap; }
.rev-dim { font-size: var(--text-xs); color: var(--ink-2); }
.rev-dim i { font-style: normal; color: var(--star); }
.rev-bun { width: 28px; height: 28px; object-fit: contain; flex-shrink: 0; }
.rev-body {
    margin: var(--sp-2) 0 0;
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
    white-space: pre-wrap;
    font-weight: 400;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
}
.rev-body.open { display: block; overflow: visible; }
.rev-more {
    margin-top: var(--sp-hair);
    padding: 0;
    border: 0;
    background: none;
    color: var(--brand-dark);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
}
.rev-imgs { display: flex; gap: var(--sp-2); margin-top: var(--sp-2); flex-wrap: wrap; }
.rev-imgs img { width: 68px; height: 68px; object-fit: cover; border-radius: var(--radius-sm); }
.rev-foot { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); }
.rev-tags { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
.rev-ops { margin-left: auto; display: flex; align-items: center; gap: var(--sp-3); flex-shrink: 0; }
.rev-like {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    background: none;
    border: none;
    cursor: pointer;
    color: var(--ink-2);
    font-size: var(--text-xs);
    padding: 0;
    font-family: inherit;
}
.rev-like img { width: var(--icon-sm); height: var(--icon-sm); object-fit: contain; }
.rev-like.on { color: var(--brand); }
.rev-report { color: var(--ink-2); text-decoration: none; }
.rev-report:hover { color: var(--brand); }
/* 空态 / 分页 */
.empty-tip { text-align: center; color: var(--ink-2); padding: var(--sp-6) 0; font-size: var(--text-sm); }
.empty-tip .write-btn { margin-left: var(--sp-2); vertical-align: middle; }
.pager { display: flex; justify-content: center; margin-top: var(--sp-4); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 阅读宽度：780px 居中，信息与评价行宽更舒适（覆盖全局 1080） */
    .page-wrap { max-width: 780px; }
    /* 封面图：宽幅下加高保持视觉分量 */
    .hero-img { height: 280px; }
}

/* ===== 桌面适配（≥1200）===== */
</style>
