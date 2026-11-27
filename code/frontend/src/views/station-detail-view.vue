<template>
    <div class="page-wrap" v-if="data">
        <!-- 档口详情（对齐 P05-档口详情.html）：顶栏 → 轮播 → 信息 → 互动行 → 推荐菜 → 菜品 → 评分维度 → 同学评价 -->
        <!-- 顶部栏：仅「返回 + 分享」两枚圆形浮钮（原型 C7：三点菜单已删） -->
        <div class="topbar">
            <span class="icircle" @click="$router.back()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="topbar-title">{{ data.station.name }}</b>
            <span class="icircle" @click="open_share">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4" /><path d="M8 7.5L12 3.5l4 4" /><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
            </span>
        </div>

        <!-- 封面：接口仅返回单张封面，不做多图轮播（原左右箭头/角标是假交互，已移除） -->
        <div class="carousel">
            <img v-if="data.station.cover_object_key" :src="cover_url(data.station.cover_object_key)" alt="档口封面" />
            <div v-else class="carousel-fallback img-fallback">{{ data.station.name.slice(0, 1) }}</div>
        </div>

        <!-- 分享弹窗：可复制链接，点击弹窗外区域关闭（不显示二维码） -->
        <div v-if="share_open" class="share-mask" @click.self="share_open = false">
            <div class="share-box card fade-up">
                <b class="share-title">分享给同学</b>
                <div class="share-link">{{ share_link }}</div>
                <button class="share-copy" @click="copy_link">{{ copied ? '已复制 ✓' : '复制链接' }}</button>
            </div>
        </div>

        <!-- 信息区：名称 / 食堂归属 / 品类标签（人均、营业时间字段档口接口未返回，接口补充后在此行展示） -->
        <div class="info">
            <h1 class="info-name">{{ data.station.name }}</h1>
            <router-link class="info-crumb" :to="`/canteen/${data.station.canteen_id}`">{{ data.station.canteen_name }} ›</router-link>
            <div class="info-score" v-if="summary && summary.review_count > 0">
                <b class="star-text score-num">★ {{ fmt_score(summary.rating_avg) }}</b>
                <span class="muted">{{ summary.review_count }} 条评价</span>
            </div>
            <div class="chip-row">
                <span class="chip">{{ data.station.category }}</span>
                <span class="chip" :class="{ off: data.station.status !== 0 }">{{ data.station.status === 0 ? '营业中' : '休摊中' }}</span>
            </div>
        </div>

        <!-- 档口公告（保留原动态数据接线） -->
        <div v-for="p in data.posts" :key="p.id" class="post-bar">
            <span class="post-ico">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
            </span>
            <span class="chip">{{ post_label(p.type) }}</span>
            <span class="post-text">{{ p.content }}</span>
            <span class="post-time">{{ time_ago(p.created_at) }}</span>
        </div>

        <!-- 互动行：想吃 / 吃过 / 打卡 / 收藏（已收藏再次点击即取消，可重新收藏） -->
        <div class="duo">
            <button class="duo-btn want" @click="set_want">
                <img src="/assets/icons/icon-want.png" alt="" />{{ fav === 0 ? '已想吃' : '想吃' }}
            </button>
            <button class="duo-btn ate" @click="go_publish(1)">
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

        <!-- 同学推荐菜：点卡进对应菜品详情 -->
        <template v-if="recommended.length">
            <div class="sec"><b>同学推荐菜</b><span>共 {{ recommended.length }} 道</span></div>
            <div class="reco-scroll">
                <div v-for="d in recommended" :key="`reco_${d.id}`" class="reco-card" @click="go_dish(d.id)">
                    <img v-if="d.coverObjectKey" :src="cover_url(d.coverObjectKey)" loading="lazy" alt="" />
                    <div v-else class="reco-fb img-fallback">{{ d.name.slice(0, 1) }}</div>
                    <div class="reco-dn">
                        <b>{{ d.name }}</b>
                        <span class="muted">¥{{ d.price }}<i v-if="d.reviewCount > 0"> · {{ d.reviewCount }} 评</i></span>
                    </div>
                </div>
            </div>
        </template>

        <!-- 菜品列表：行点击进菜品详情 -->
        <div class="sec"><b>菜品（{{ data.dishes.length }}）</b></div>
        <div class="dish-list card" v-if="data.dishes.length">
            <div v-for="d in data.dishes" :key="d.id" class="dish-row" @click="$router.push(`/dish/${d.id}`)">
                <div class="dish-thumb img-fallback">
                    <img v-if="d.cover_object_key" :src="cover_url(d.cover_object_key)" loading="lazy" alt="" />
                    <span v-else>{{ d.name.slice(0, 1) }}</span>
                </div>
                <div class="dish-mid">
                    <b>{{ d.name }}</b>
                    <div class="dish-tags">
                        <span v-for="t in split_tags(d.taste_tags)" :key="t" class="chip">{{ t }}</span>
                    </div>
                </div>
                <div class="dish-right">
                    <span class="price score-num">¥{{ d.price }}</span>
                    <span v-if="d.rating_avg > 0" class="wr score-num">{{ fmt_score(d.rating_avg) }}</span>
                </div>
                <span class="row-btn">查看 ›</span>
            </div>
        </div>
        <div v-else class="empty-tip">这个窗口还没有录入菜品</div>

        <!-- 评分与维度：按点位类型动态维度（堂食含排队体验、不含配送速度），均分 = dim_sums ÷ review_count -->
        <template v-if="summary && summary.review_count > 0">
            <div class="sec"><b>评分与维度</b><span>{{ summary.review_count }} 人评均分</span></div>
            <div class="score-zone card">
                <div class="score-side">
                    <img v-if="score_bun(summary.rating_avg)" class="score-bun" :src="score_bun(summary.rating_avg)" alt="" />
                    <b class="big-avg score-num">{{ fmt_score(summary.rating_avg) }}</b>
                </div>
                <div class="dim-side">
                    <div v-for="d in shown_dims" :key="d.key" class="dim-row">
                        <span class="dim-name">{{ d.name }}</span>
                        <span class="dim-track"><span class="dim-bar" :style="{ width: (d.avg / 5) * 100 + '%' }"></span></span>
                        <span class="dim-val score-num">{{ d.avg.toFixed(1) }}</span>
                    </div>
                </div>
            </div>
        </template>

        <!-- 同学评价：写评价 → 发布页（预选窗口） -->
        <div class="sec">
            <b>同学评价（{{ review_total }}）</b>
            <button class="write-btn" @click="go_publish(1)">＋ 写评价</button>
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
            还没有同学评价
            <button class="write-btn" @click="go_publish(1)">写第一条</button>
        </div>
        <button v-if="reviews.length < review_total" class="more-btn" @click="load_more">查看更多评价</button>
    </div>
</template>

<script setup>
/**
 * 窗口详情（暖纸奶油风改版，对齐 P05）：
 * 顶栏返回/分享（链接弹窗）→ 封面轮播示意 → 信息区 → 想吃/吃过/打卡 → 推荐菜 → 菜品列表 → 动态维度评分 → 同学评价
 * 保留原有 station_detail / dimensions / favorite 接线与业务方法
 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_content, api_review, api_favorite, api_checkin } from '../api';
import FavGroupPicker from '../components/fav-group-picker.vue';
import { useAuthStore } from '../stores/auth';
import { time_ago, fmt_score, cover_url } from '../utils/format';
import { use_escape_close } from '../utils/escape';
import { copy_text } from '../utils/clipboard';
import { site_url } from '../utils/asset-base';
import UserAvatar from '../components/user-avatar.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const data = ref(null);
const summary = ref(null);
// 维度配置（按窗口所属点位类型）
const dims = ref([]);
// 收藏状态（T-09 分组化）：null 未收藏；0 想吃 / 1 常吃 / 2 自定义（listType）
const fav = ref(null);
// 分组选择弹层
const picker_on = ref(false);
// 评价列表状态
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
// 分享弹窗状态
const share_open = ref(false);
use_escape_close(() => share_open.value, () => { share_open.value = false; });
const share_link = ref('');
const copied = ref(false);
// 商家打卡（一键）：今日是否已打卡 / 请求中
const checkin_done = ref(false);
const checkin_loading = ref(false);

/**
 * 展示的维度条：均分 = dim_sums[key] ÷ review_count，均分为 0 的维度不显示
 */
const shown_dims = computed(() => {
    if (!summary.value || !summary.value.review_count) return [];
    return dims.value
        .map((d) => ({ key: d.key, name: d.name, avg: (summary.value.dim_sums?.[d.key] || 0) / summary.value.review_count }))
        .filter((d) => d.avg > 0);
});

// 档口推荐菜（后端新字段 recommended，元素同菜品卡；最多展示 3 个）
const recommended = computed(() => (data.value?.recommended || []).slice(0, 3));

/**
 * 公告文案
 */
function post_label(t) {
    return { new_dish: '上新', menu_change: '换菜', away: '休摊', promo: '优惠' }[t] || '动态';
}

/**
 * 逗号分隔标签串 → 数组（空串防御）
 * @param {string} s
 */
function split_tags(s) {
    return (s || '').split(',').filter(Boolean);
}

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
 * 打开分享弹窗：链接取当前地址
 */
function open_share() {
    // App 内 location.origin 是 https://localhost，分享链接必须指向线上站点
    share_link.value = site_url(`/station/${route.params.id}`);
    copied.value = false;
    share_open.value = true;
}

/**
 * 复制链接：原生剪贴板 / clipboard API / execCommand 三级兜底
 */
async function copy_link() {
    const ok = await copy_text(share_link.value);
    if (!ok) { ElMessage.error('复制失败，请长按链接手动复制'); return; }
    copied.value = true;
    ElMessage.success('链接已复制');
    setTimeout(() => { copied.value = false; }, 1500);
}

/**
 * 推荐菜卡点击 → 对应菜品详情
 * @param {number} id 菜品 id
 */
function go_dish(id) {
    router.push(`/dish/${id}`);
}

/**
 * 加载评价列表（最热 / 最新）
 */
async function load_reviews() {
    const res = await api_review.list({ subjectType: 1, subjectId: route.params.id, sort: sort.value, page: page.value });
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
 * 加载更多（追加下一页）
 */
async function load_more() {
    page.value += 1;
    const res = await api_review.list({ subjectType: 1, subjectId: route.params.id, sort: sort.value, page: page.value });
    reviews.value = reviews.value.concat(res.list);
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
        await api_favorite.remove(1, id);
        fav.value = null;
        ElMessage.success('已取消想吃');
    } else {
        await api_favorite.set({ subjectType: 1, subjectId: id, listType: 0 });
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
            subjectType: 1, subjectId: Number(route.params.id), listType,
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
        await api_favorite.remove(1, Number(route.params.id));
    } catch {
        return;
    }
    fav.value = null;
    ElMessage.success('已取消收藏');
}

/**
 * 去发布（预选窗口）
 * @param {number} subjectType
 */
function go_publish(subjectType) {
    router.push({ path: '/publish', query: { type: subjectType, id: route.params.id } });
}

/**
 * 商家一键打卡：传档口 id，后端解析到所属点位；当天同店重复按「今日已打卡」处理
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
        await api_checkin.create({ stationId: Number(route.params.id) });
        checkin_done.value = true;
        ElMessage.success('打卡成功，已记录到「我的打卡」');
    } catch (e) {
        if (e?.response?.status === 409) {
            checkin_done.value = true;
            ElMessage.info('今天已经在这个档口打过卡啦');
        }
    } finally {
        checkin_loading.value = false;
    }
}

/**
 * 回显今日打卡态：本人打卡记录按所属点位（canteen_id）匹配
 * 说明：后端打卡落在点位上，档口/菜品打卡也归到同一 canteen_id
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
    data.value = await api_content.station_detail(id);
    summary.value = data.value.summary;
    // 维度配置：按窗口所属点位类型拉取
    dims.value = await api_content.dimensions(data.value.station.canteen_type);
    // 今日打卡态（已打卡则按钮直接显示「已打卡」，不再请求）
    await load_checkin_state(data.value.station.canteen_id);
    // 收藏初始态：单对象 status 接口（不再整表拉取比对）
    if (auth.is_login) {
        const st = await api_favorite.status(1, id).catch(() => null);
        // T-09 契约就绪后 status 返回所属组（listType），未返回前默认按「想吃」展示
        fav.value = st && st.favored ? Number(st.listType ?? st.list_type ?? 0) : null;
    }
    // 评价列表
    await load_reviews();
});
</script>

<style scoped>
/* 顶部栏：返回 + 居中标题 + 分享 */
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
/* 轮播区：无框圆角卡 + 弥散阴影；箭头/角标浮层 */
.carousel {
    position: relative;
    height: 230px;
    border-radius: var(--radius);
    overflow: hidden;
    box-shadow: var(--shadow-soft);
    background: var(--paper);
}
.carousel > img { width: 100%; height: 100%; object-fit: cover; display: block; }
.carousel-fallback { width: 100%; height: 100%; font-size: var(--text-display-1); }
/* 分享弹窗：居中卡面小盒，遮罩点击关闭 */
.share-mask {
    position: fixed;
    inset: 0;
    background: rgba(58, 46, 26, 0.4);
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: center;
}
.share-box { width: 309px; max-width: 86vw; border-radius: var(--radius-sm); }
.share-title { font-size: var(--text-base); }
.share-link {
    margin-top: var(--sp-3);
    background: var(--page);
    border: 1px solid var(--line);
    border-radius: var(--radius-6);
    padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-xs);
    color: var(--ink-3);
    word-break: break-all;
    user-select: all;
}
.share-copy {
    margin-top: var(--sp-4);
    width: 100%;
    height: 40px;
    border-radius: var(--radius-6);
    background: var(--ink);
    color: var(--paper);
    border: none;
    font-size: var(--text-sm);
    font-weight: 700;
    cursor: pointer;
}
/* 信息区 */
.info { padding: var(--sp-4) var(--sp-hair) 0; }
.info-name { margin: 0; font-size: var(--text-lg); font-weight: 800; }
.info-crumb { display: inline-block; margin-top: var(--sp-1); font-size: var(--text-xs); color: var(--brand); text-decoration: none; }
.info-crumb:hover { color: var(--brand-dark); }
.info-score { display: flex; align-items: baseline; gap: var(--sp-2); margin-top: var(--sp-3); }
.star-text { color: var(--star); font-size: var(--text-base); font-weight: 700; }
.muted { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.chip-row { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-3); }
.chip.off { background: var(--page); color: var(--ink-2); }
/* 公告条：1px 虚线淡纸签 */
.post-bar {
    margin-top: var(--sp-3);
    background: var(--paper);
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
    padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-xs);
    display: flex;
    gap: var(--sp-2);
    align-items: center;
    font-weight: 400;
}
.post-ico { color: var(--brand); flex-shrink: 0; display: flex; }
.post-text { flex: 1; min-width: 0; }
.post-time { margin-left: auto; color: var(--ink-2); font-size: var(--text-xs); flex-shrink: 0; }
/* 互动行：想吃（墨底）/ 吃过（卡面）/ 打卡（标签底）；按钮文案强制单行 */
.duo { display: flex; gap: var(--sp-2); margin-top: var(--sp-4); }
.duo-btn {
    flex: 1;
    min-width: 0;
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
/* 推荐菜横滑 */
.reco-scroll { display: flex; gap: var(--sp-3); overflow-x: auto; padding-bottom: var(--sp-1); scrollbar-width: none; }
.reco-scroll::-webkit-scrollbar { display: none; }
.reco-card {
    width: 108px;
    flex-shrink: 0;
    background: var(--paper);
    border-radius: var(--radius);
    overflow: hidden;
    box-shadow: var(--shadow-soft);
    cursor: pointer;
}
.reco-card img { width: 100%; height: 76px; object-fit: cover; display: block; }
.reco-fb { width: 100%; height: 76px; font-size: var(--text-xl); }
.reco-dn { padding: var(--sp-2) var(--sp-3) var(--sp-3); display: flex; flex-direction: column; gap: var(--sp-1); }
.reco-dn b { font-size: var(--text-xs); }
.reco-dn .muted i { font-style: normal; }
/* 菜品列表：宽松行高 + 1px 细线分隔 */
.dish-list { padding: var(--sp-1) var(--sp-4); }
.dish-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-4) 0;
    border-bottom: 1px solid var(--line);
    cursor: pointer;
}
.dish-row:last-child { border-bottom: none; }
.dish-thumb {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-sm);
    overflow: hidden;
    flex-shrink: 0;
    font-size: var(--text-lg);
    display: flex;
    align-items: center;
    justify-content: center;
}
.dish-thumb img { width: 100%; height: 100%; object-fit: cover; }
.dish-mid { flex: 1; min-width: 0; }
.dish-tags { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-2); }
.dish-right { display: flex; gap: var(--sp-3); align-items: baseline; flex-shrink: 0; }
.price { color: var(--brand); font-size: var(--text-base); }
.wr { color: var(--star); font-size: var(--text-base); }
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
/* 评价区 */
.write-btn {
    border: 0; border-radius: var(--radius-pill);
    background: var(--brand); color: var(--paper);
    font-size: var(--text-xs); font-weight: 700;
    padding: var(--sp-2) var(--sp-4); cursor: pointer;
}
.write-btn:hover { filter: brightness(1.06); }
/* 菜品行「查看」引导按钮 */
.row-btn {
    flex-shrink: 0; align-self: center; margin-left: var(--sp-2);
    border: 1px solid var(--line); border-radius: var(--radius-pill);
    background: var(--paper); color: var(--brand-dark);
    font-size: var(--text-xs); font-weight: 700; padding: var(--sp-1) var(--sp-3);
}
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
/* 评价卡：紧凑排版（一屏放下更多），长文默认 3 行后可展开 */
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
/* 空态 / 加载更多 */
.empty-tip { text-align: center; color: var(--ink-2); padding: var(--sp-6) 0; font-size: var(--text-sm); }
.empty-tip .write-btn { margin-left: var(--sp-2); vertical-align: middle; }
.more-btn {
    display: block;
    width: 100%;
    margin-top: var(--sp-3);
    padding: var(--sp-3);
    border-radius: var(--radius-sm);
    background: var(--paper);
    border: 1px solid var(--line);
    box-shadow: var(--shadow-soft);
    color: var(--ink);
    font-size: var(--text-sm);
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
}

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 页面列宽：详情类页面统一 920px 宽幅档（覆盖全局 1080） */
    .page-wrap { max-width: 920px; }
    /* 封面轮播：宽幅下加高 */
    .carousel { height: 320px; }
    /* 推荐菜：横滑改 2 列网格，卡片铺满列宽 */
    .reco-scroll { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3); overflow: visible; }
    /* 推荐菜卡：取消移动端固定小卡宽度，封面加高 */
    .reco-card { width: auto; }
    .reco-card img, .reco-fb { height: 110px; }
    /* 卡面文字随加宽放大一档 */
    .reco-dn { padding: var(--sp-3) var(--sp-3) var(--sp-3); }
    .reco-dn b { font-size: var(--text-sm); }
    /* 菜品列表：单列行改 2 列网格 */
    .dish-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--sp-5); padding: var(--sp-3) var(--sp-5); }
    /* 网格化后取消行分隔线，改用行内边距呼吸感（移动端分隔线不受影响） */
    .dish-row { border-bottom: none; }
}

/* ===== 桌面适配（≥1200）===== */
@media (min-width: 1200px) {
    /* 超宽屏：推荐菜与菜品列表升 3 列 */
    .reco-scroll { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .dish-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
