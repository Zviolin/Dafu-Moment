<template>
    <div class="page-wrap user-page">
        <!-- 用户不存在/加载失败兜底（拦截器已提示具体原因） -->
        <div v-if="failed" class="empty-tip card">这位同学的主页走丢了…</div>

        <template v-else>
            <!-- 名片区：头像 + 昵称/认证/头衔 + 关注·私信·分享 -->
            <section v-if="user" class="hero card fade-up">
                <div class="hero-main">
                    <user-avatar :user="user" :size="76" class="hero-avatar" />
                    <div class="hero-id">
                        <div class="nick-row">
                            <h1 class="nick">{{ user.nickname }}</h1>
                            <span v-if="user.fzuVerified" class="cert-tag">校内已认证</span>
                            <span v-if="title" class="title-pill" :class="{ max: title.is_max }">
                                {{ title.name }} · Lv.{{ title.level }}
                            </span>
                        </div>
                        <div class="meta-row">
                            <span class="meta">加入于 {{ joined_date }}</span>
                            <i class="meta-dot"></i>
                            <span class="meta">贡献 {{ fmt_num(stats.contribution) }}</span>
                        </div>
                    </div>
                    <div class="hero-ops">
                        <template v-if="!is_self">
                            <button
                                class="op-btn follow"
                                :class="{ on: followed }"
                                :disabled="busy_follow || !follow_available"
                                @click="toggle_follow"
                            >
                                {{ followed ? '已关注' : '+ 关注' }}
                            </button>
                            <button class="op-btn msg" @click="open_message">私信</button>
                        </template>
                        <template v-else>
                            <button class="op-btn follow" @click="open_visibility">主页设置</button>
                            <router-link class="op-btn edit" to="/me">编辑资料</router-link>
                        </template>
                        <button class="op-btn share" @click="copy_link">{{ copied ? '链接已复制' : '分享主页' }}</button>
                    </div>
                </div>
            </section>

            <!-- 主体：桌面侧栏（数据/头衔）+ 主区（三板块内容流）；移动端单列 -->
            <div class="layout">
                <aside class="side">
                    <div class="stat-card card fade-up">
                        <div class="stat-grid">
                            <div
                                v-for="s in stat_items" :key="s.key" class="stat"
                                :class="{ link: s.clickable }"
                                :role="s.clickable ? 'button' : null"
                                :tabindex="s.clickable ? 0 : null"
                                @click="s.clickable && open_follows(s.kind)"
                                @keydown.enter="s.clickable && open_follows(s.kind)"
                            >
                                <b class="score-num" :class="{ dim: s.value === null }">{{ fmt_num(s.value) }}</b>
                                <span>{{ s.label }}</span>
                            </div>
                        </div>
                    </div>

                    <div v-if="title" class="title-card card fade-up">
                        <div class="tc-head">
                            <b class="tc-name">{{ title.name }}</b>
                            <span class="tc-lv">Lv.{{ title.level }}</span>
                        </div>
                        <div class="tc-bar"><i :style="{ width: title.progress + '%' }"></i></div>
                        <div class="tc-foot">
                            {{ title.is_max ? '已达最高头衔，继续分享好吃哒～' : `距「${title.next_name}」还差 ${title.remaining} 贡献` }}
                        </div>
                    </div>
                </aside>

                <main class="main">
                    <!-- 三板块 Tab：点评 / 打卡 / 动态（即入口按钮） -->
                    <div class="tabs" role="tablist">
                        <button
                            v-for="t in TABS" :key="t.key" class="tab" :class="{ on: active_tab === t.key }"
                            role="tab" :aria-selected="active_tab === t.key" @click="switch_tab(t.key)"
                        >
                            {{ t.name }}<em>{{ counts[t.key] || 0 }}</em>
                        </button>
                    </div>

                    <!-- 自己访问：标记当前板块已隐藏（仅自己可见） -->
                    <div v-if="is_self && current_hidden" class="vis-note">
                        这个板块当前已隐藏，仅你自己可见
                        <button @click="open_visibility">去设置</button>
                    </div>

                    <!-- 他人访问且板块已隐藏 -->
                    <div v-if="hidden" class="empty-tip card">TA 没有公开这部分内容</div>

                    <template v-else>
                        <!-- 点评 -->
                        <template v-if="active_tab === 'reviews'">
                            <el-skeleton :loading="loading" animated :count="2">
                                <template #template>
                                    <div class="skel"><el-skeleton-item variant="rect" style="height: 128px; border-radius: var(--radius-12)" /></div>
                                </template>
                                <template #default>
                                    <div class="rev-list">
                                        <article v-for="r in reviews" :key="r.id" class="review-row card fade-up" @click="go_review(r)">
                                            <div class="r-head">
                                                <b class="r-subject">{{ r.subjectName || '未知对象' }}</b>
                                                <span class="chip">{{ SUBJECT_TYPE_NAME[r.subjectType] }}</span>
                                                <span class="time">{{ time_ago(r.createdAt) }}</span>
                                            </div>
                                            <p class="r-content">{{ r.content || '（纯图点评）' }}</p>
                                            <div v-if="(r.images || []).length" class="r-imgs">
                                                <img v-for="k in (r.images || []).slice(0, 3)" :key="k" :src="img_url(k)" loading="lazy" alt="" />
                                            </div>
                                            <div class="r-foot">
                                                <span class="r-score score-num">★ {{ fmt_score(r.overallScore) }}</span>
                                                <span class="r-likes">
                                                    <img class="like-img" src="/assets/icons/icon-like.png" alt="赞" />{{ r.likeCount || 0 }}
                                                </span>
                                            </div>
                                        </article>
                                    </div>
                                    <div v-if="!loading && reviews.length === 0" class="empty-tip card">还没有公开点评</div>
                                </template>
                            </el-skeleton>
                        </template>

                        <!-- 打卡（独立 Tab，不进入社区流） -->
                        <template v-else-if="active_tab === 'checkins'">
                            <div v-if="loading && !checkins.length" class="skel-list">
                                <div v-for="n in 2" :key="n" class="skeleton" />
                            </div>
                            <div v-else class="ck-list">
                                <article v-for="c in checkins" :key="c.id" class="ck-card card fade-up" @click="go_checkin(c)">
                                    <div class="ck-head">
                                        <b class="ck-shop">{{ c.canteenName }}</b>
                                        <span class="chip">{{ c.checkinDate }}</span>
                                        <button v-if="is_self" class="del-btn" @click.stop="remove_checkin(c)">删除</button>
                                    </div>
                                    <div v-if="c.dishes.length" class="ck-dishes">
                                        <span v-for="d in c.dishes" :key="d.id" class="chip">{{ d.name }}</span>
                                    </div>
                                    <p v-if="c.note" class="ck-note">{{ c.note }}</p>
                                    <div v-if="c.photos.length" class="r-imgs">
                                        <img v-for="(k, i) in c.photos.slice(0, 3)" :key="i" :src="img_url(k)" loading="lazy" alt="" />
                                    </div>
                                </article>
                                <div v-if="!checkins.length" class="empty-tip card">还没有公开打卡</div>
                            </div>
                        </template>

                        <!-- 动态 -->
                        <template v-else>
                            <div v-if="loading && !posts.length" class="skel-list">
                                <div v-for="n in 2" :key="n" class="skeleton" />
                            </div>
                            <div v-else class="post-list">
                                <article v-for="p in posts" :key="p.id" class="dyn-card card fade-up" @click="go_post(p)">
                                    <p class="dyn-content">{{ p.content }}</p>
                                    <media-swiper v-if="p.media && p.media.length" :media="p.media" @open="go_post(p)" />
                                    <div v-if="p.refs.length" class="refs">
                                        <div class="refs-head">
                                            <span class="refs-title">地点合集</span>
                                            <span class="refs-count">共 {{ p.refs.length }} 个地点</span>
                                        </div>
                                        <div class="refs-body" :class="{ multi: p.refs.length > 1 }">
                                            <div
                                                class="refs-track"
                                                @pointerdown="refs_down" @pointermove="refs_move" @pointerup="refs_up" @pointercancel="refs_up"
                                                @click.capture="refs_click"
                                            >
                                                <button v-for="(r, ri) in p.refs" :key="`${r.kind}-${r.id}`" class="ref-item" @click.stop="go_ref(r)">
                                                    <span class="ref-thumb">
                                                        <img v-if="ref_img(p, ri)" :src="ref_img(p, ri)" alt="" loading="lazy" />
                                                        <img v-else :src="ref_icon(r.kind)" alt="" loading="lazy" />
                                                    </span>
                                                    <span class="ref-meta">
                                                        <b class="ref-name">{{ r.name }}</b>
                                                        <span class="ref-kind">{{ ref_label(r.kind) }}</span>
                                                    </span>
                                                </button>
                                            </div>
                                            <!-- 多个地点时给出右侧翻页按钮，引导横向滑动 -->
                                            <button
                                                v-if="p.refs.length > 1" class="refs-next"
                                                aria-label="查看下一个地点" @click.stop="scroll_refs"
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7" /></svg>
                                            </button>
                                        </div>
                                    </div>
                                    <div class="dyn-foot">
                                        <span class="time">{{ time_ago(p.created_at) }}</span>
                                        <span v-if="is_self && p.visibility === 3" class="vis-chip">仅自己可见</span>
                                        <span v-else-if="is_self && p.visibility === 2" class="vis-chip">仅关注可见</span>
                                        <span class="r-likes"><img class="like-img" src="/assets/icons/icon-like.png" alt="赞" />{{ p.like_count || 0 }}</span>
                                        <button v-if="is_self" class="del-btn" @click.stop="remove_post(p)">删除</button>
                                    </div>
                                </article>
                                <div v-if="!posts.length" class="empty-tip card">还没有公开动态</div>
                            </div>
                        </template>

                        <div v-if="current_total > page_size" class="pager">
                            <el-pagination
                                layout="prev, pager, next" :total="current_total" :page-size="page_size"
                                v-model:current-page="page" @current-change="load_tab"
                            />
                        </div>
                    </template>
                </main>
            </div>
        </template>

        <!-- 主页设置（仅自己）：一键全部公开/隐藏 + 三板块独立开关 -->
        <el-dialog v-model="vis_open" title="主页设置" width="360px">
            <div class="vis-hint">控制别人访问你主页时能看到哪些板块；隐藏后仅你自己可见。</div>
            <div class="vis-row">
                <span class="vis-name">点评</span>
                <el-switch v-model="vis_form.showReviews" />
            </div>
            <div class="vis-row">
                <span class="vis-name">打卡</span>
                <el-switch v-model="vis_form.showCheckins" />
            </div>
            <div class="vis-row">
                <span class="vis-name">动态</span>
                <el-switch v-model="vis_form.showPosts" />
            </div>
            <div class="vis-quick">
                <button class="q-btn" @click="set_all(true)">全部公开</button>
                <button class="q-btn" @click="set_all(false)">全部隐藏</button>
            </div>
            <template #footer>
                <el-button @click="vis_open = false">取消</el-button>
                <el-button type="primary" :loading="vis_saving" @click="save_visibility">保存</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 个人主页（/user/:id）：名片 + 数据/头衔侧栏 + 点评/打卡/动态三 Tab
 * - 三 Tab 即三个板块入口，默认点评；URL 用 ?tab= 记录，切 Tab 可直达
 * - 自己访问：显示「主页设置」，支持一键全部公开/隐藏与逐项开关
 * - 他人访问：隐藏板块返回空列表，页面显示「TA 没有公开这部分内容」
 * - 打卡只展示本人公开打卡；匿名打卡不回到作者主页
 */
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_user, api_checkin, api_post } from '../api';
import { useAuthStore } from '../stores/auth';
import UserAvatar from '../components/user-avatar.vue';
import MediaSwiper from '../components/media-swiper.vue';
import { time_ago, fmt_score, SUBJECT_TYPE_NAME } from '../utils/format';
import { copy_text } from '../utils/clipboard';
import { site_url } from '../utils/asset-base';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

/** 三个板块 Tab（点评/打卡/动态） */
const TABS = [
    { key: 'reviews', name: '点评' },
    { key: 'checkins', name: '打卡' },
    { key: 'posts', name: '动态' },
];

const user = ref(null);
const stats = ref({});
const title = ref(null);
const follow = ref({ available: false, following_count: 0, follower_count: 0, followed: false });
const reviews = ref([]);
const checkins = ref([]);
const posts = ref([]);
const counts = ref({ reviews: 0, checkins: 0, posts: 0 });
const visibility = ref({ show_reviews: true, show_checkins: true, show_posts: true, is_self: false });
const hidden = ref(false);
const active_tab = ref(['reviews', 'checkins', 'posts'].includes(String(route.query.tab)) ? String(route.query.tab) : 'reviews');
const page_size = ref(10);
const page = ref(1);
const loading = ref(false);
const failed = ref(false);
const busy_follow = ref(false);
const copied = ref(false);

/** 当前 Tab 的总条数（分页用） */
const current_total = computed(() => Number(counts.value[active_tab.value]) || 0);

/** 当前 Tab 对应的板块是否被自己隐藏（仅自己访问时有意义） */
const current_hidden = computed(() => {
    if (active_tab.value === 'reviews') return !visibility.value.show_reviews;
    if (active_tab.value === 'checkins') return !visibility.value.show_checkins;
    return !visibility.value.show_posts;
});

/** 当前查看的是否为自己的主页 */
const is_self = computed(() => !!auth.user && Number(auth.user.id) === Number(route.params.id));

/** 关注关系是否可用（follow_relation 表待建时后端返回 available=false） */
const follow_available = computed(() => follow.value.available !== false);

/** 关注按钮当前态（以服务端返回为准） */
const followed = computed(() => !!follow.value.followed);

/** 统计六宫格：关注/粉丝来自关注关系，其余来自 T-21 贡献统计；关系表未建时关注/粉丝显示「—」而非假 0 */
const stat_items = computed(() => [
    { key: 'following', label: '关注', value: follow_available.value ? (follow.value.following_count || 0) : null, kind: 'following', clickable: follow_available.value },
    { key: 'follower', label: '粉丝', value: follow_available.value ? (follow.value.follower_count || 0) : null, kind: 'fans', clickable: follow_available.value },
    { key: 'like', label: '获赞', value: stats.value.like_count || 0 },
    { key: 'review', label: '点评', value: stats.value.review_count || 0 },
    { key: 'checkin', label: '打卡', value: stats.value.check_in_count || 0 },
    { key: 'spot', label: '足迹', value: stats.value.spot_count || 0 },
]);

/**
 * 关注 / 粉丝数字 → 对应用户的列表页
 * 自己与他人主页统一走 /user/:id/follows（列表页按 id 拉取）
 * @param {string} kind following|fans
 */
function open_follows(kind) {
    if (!follow_available.value || !kind) return;
    router.push({ path: `/user/${route.params.id}/follows`, query: { tab: kind } });
}

/** 注册时间格式化 YYYY-MM-DD（createdAt 缺省防御） */
const joined_date = computed(() => String(user.value?.createdAt || user.value?.created_at || '').slice(0, 10) || '—');

/**
 * 数字展示：≥10000 收敛为「万」，避免侧栏数字撑破栅格；null 表示该指标暂不可用
 * @param {number|null} v
 * @returns {string}
 */
function fmt_num(v) {
    if (v === null || v === undefined) return '—';
    const n = Number(v) || 0;
    if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
    return String(n);
}

/**
 * 图片地址：对象键走 /img 代理，完整链接与站内路径原样返回
 * @param {string} k
 * @returns {string}
 */
function img_url(k) {
    const s = String(k || '');
    if (!s) return '';
    return /^(https?:|blob:|\/)/.test(s) ? s : `/img/${s}`;
}

/**
 * 引用类型文案
 * @param {string} kind
 * @returns {string}
 */
function ref_label(kind) {
    if (kind === 'checkin') return '打卡';
    if (kind === 'review') return '点评';
    if (kind === 'canteen') return '食堂';
    if (kind === 'station') return '档口';
    if (kind === 'dish') return '菜品';
    return kind || '关联';
}

/**
 * 引用卡缩略图：优先取动态实拍图（按引用顺序轮流），无图时走类型插画兜底
 * @param {Object} p - 动态
 * @param {number} i - 引用下标
 * @returns {string}
 */
function ref_img(p, i) {
    const media = Array.isArray(p.media) ? p.media : [];
    const m = media[i % (media.length || 1)];
    return m && m.kind !== 'journal' && m.key ? img_url(m.key) : '';
}

/**
 * 引用类型兜底插画（保证每条引用都有图）
 * @param {string} kind
 * @returns {string}
 */
function ref_icon(kind) {
    if (kind === 'dish') return '/assets/icons/icon-eaten.png';
    if (kind === 'station') return '/assets/icons/scene-stall.png';
    if (kind === 'canteen') return '/assets/icons/scene-canteen.png';
    if (kind === 'checkin') return '/assets/icons/ill-checkin.png';
    if (kind === 'review') return '/assets/icons/tab-circle.png';
    return '/assets/icons/09_功能插画_饭MBTI_餐具菜单.png';
}

/**
 * 拉取主页数据（当前 Tab + 当前页）
 * @param {boolean} reset 是否重置到第一页
 */
async function load_profile(reset = true) {
    if (reset) page.value = 1;
    loading.value = true;
    failed.value = false;
    try {
        const d = await api_user.profile(Number(route.params.id), { tab: active_tab.value, page: page.value });
        user.value = d.user;
        stats.value = d.stats || {};
        title.value = d.title || null;
        follow.value = d.follow || follow.value;
        visibility.value = d.visibility || visibility.value;
        counts.value = d.counts || counts.value;
        hidden.value = !!d.hidden;
        reviews.value = d.reviews?.list || [];
        checkins.value = d.checkins?.list || [];
        posts.value = d.posts?.list || [];
        const size = d.reviews?.size || d.checkins?.size || d.posts?.size;
        if (size) page_size.value = Number(size) || 10;
    } catch {
        failed.value = true;
        user.value = null;
        reviews.value = [];
        checkins.value = [];
        posts.value = [];
    } finally {
        loading.value = false;
    }
}

/**
 * 当前 Tab 翻页（只重拉当前页，保留侧栏数据）
 */
function load_tab() {
    load_profile(false);
}

/**
 * 切换板块 Tab：同步 URL，回到第一页
 * @param {string} key reviews|checkins|posts
 */
function switch_tab(key) {
    if (active_tab.value === key) return;
    active_tab.value = key;
    router.replace({ query: { ...route.query, tab: key } });
    load_profile(true);
}

/**
 * 关注/取关：未登录先跳登录；成功后同步服务端计数（取关 404 时回读状态兜底）
 */
async function toggle_follow() {
    if (is_self.value) return;
    if (!follow_available.value) {
        ElMessage.info('关注功能即将开放，敬请期待～');
        return;
    }
    if (!auth.is_login) {
        ElMessage.info('登录后才能关注同学');
        router.push(`/login?redirect=${encodeURIComponent(route.fullPath)}`);
        return;
    }
    if (busy_follow.value) return;
    busy_follow.value = true;
    const uid = Number(route.params.id);
    const was_followed = followed.value;
    try {
        if (was_followed) {
            await api_user.unfollow(uid);
            follow.value = {
                ...follow.value,
                followed: false,
                follower_count: Math.max(0, (follow.value.follower_count || 0) - 1),
            };
        } else {
            const r = await api_user.follow(uid);
            // 并发/重复关注时服务端返回 already，粉丝数不再重复 +1
            const inc = (r && r.already) ? 0 : 1;
            follow.value = {
                ...follow.value,
                followed: true,
                follower_count: (follow.value.follower_count || 0) + inc,
            };
        }
    } catch {
        try {
            const s = await api_user.follow_status(uid);
            follow.value = { ...follow.value, followed: !!s.followed };
            // 本地状态与服务端不一致（如另一端已取关）时回读主页，校正粉丝数
            if (!!s.followed !== was_followed) await load_profile(false);
        } catch { /* 保持原状 */ }
    } finally {
        busy_follow.value = false;
    }
}

/**
 * 私信：暂未开放（保留入口，避免用户找不到沟通渠道）
 */
function open_message() {
    ElMessage.info('私信功能暂未开放，可在评论区交流～');
}

/**
 * 分享主页：复制当前页链接（Clipboard API 不可用时回退提示手动复制）
 */
async function copy_link() {
    // App 内 location.origin 是 https://localhost，分享链接必须指向线上站点
    const url = site_url(`/user/${route.params.id}`);
    if (await copy_text(url)) {
        copied.value = true;
        setTimeout(() => { copied.value = false; }, 1800);
    } else {
        ElMessage.info(`请手动复制：${url}`);
    }
}

/* ================= 主页设置（仅自己） ================= */

const vis_open = ref(false);
const vis_saving = ref(false);
const vis_form = ref({ showReviews: true, showCheckins: true, showPosts: true });

/**
 * 打开主页设置（回填当前公开状态）
 */
function open_visibility() {
    vis_form.value = {
        showReviews: !!visibility.value.show_reviews,
        showCheckins: !!visibility.value.show_checkins,
        showPosts: !!visibility.value.show_posts,
    };
    vis_open.value = true;
}

/**
 * 一键设置三个板块
 * @param {boolean} on
 */
function set_all(on) {
    vis_form.value = { showReviews: on, showCheckins: on, showPosts: on };
}

/**
 * 保存主页公开设置（成功后刷新主页，他人视角立即生效）
 */
async function save_visibility() {
    vis_saving.value = true;
    try {
        const d = await api_user.update_visibility(vis_form.value);
        visibility.value = {
            show_reviews: !!d.show_reviews,
            show_checkins: !!d.show_checkins,
            show_posts: !!d.show_posts,
            is_self: true,
        };
        ElMessage.success('主页公开设置已更新');
        vis_open.value = false;
        load_profile(false);
    } catch { /* 拦截器已提示 */ } finally {
        vis_saving.value = false;
    }
}

/* ================= 详情跳转与本人删除 ================= */

/**
 * 点评详情（纯数字 id 走 /post/:id 评价分支）
 * @param {Object} r
 */
function go_review(r) {
    router.push(`/post/${r.id}`);
}

/**
 * 打卡详情
 * @param {Object} c
 */
function go_checkin(c) {
    router.push(`/checkin/${c.id}`);
}

/**
 * 动态详情（p-{id} 走动态分支）
 * @param {Object} p
 */
function go_post(p) {
    router.push(`/post/p-${p.id}`);
}

/**
 * 引用块跳转
 * @param {Object} r
 */
function go_ref(r) {
    if (!r.url) return;
    router.push(r.url);
}

/* ===== 地点合集桌面拖拽横滑（移动端保留原生触摸滑动） ===== */
let refs_start_x = 0;
let refs_start_left = 0;
let refs_moved = false;

function refs_down(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = e.currentTarget;
    refs_start_x = e.clientX;
    refs_start_left = el.scrollLeft;
    refs_moved = false;
    el.classList.add('dragging');
    el.setPointerCapture?.(e.pointerId);
}

function refs_move(e) {
    const el = e.currentTarget;
    if (!el.classList.contains('dragging')) return;
    const dx = e.clientX - refs_start_x;
    if (Math.abs(dx) > 4) refs_moved = true;
    el.scrollLeft = refs_start_left - dx;
}

function refs_up(e) {
    e.currentTarget.classList.remove('dragging');
}

function refs_click(e) {
    if (!refs_moved) return;
    e.stopPropagation();
    e.preventDefault();
    refs_moved = false;
}

/** 地点合集「下一个」：翻到末尾后再点回到开头，始终有反馈 */
function scroll_refs(e) {
    const track = e.currentTarget.parentElement.querySelector('.refs-track');
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    if (track.scrollLeft >= max - 2) track.scrollTo({ left: 0, behavior: 'smooth' });
    else track.scrollBy({ left: track.clientWidth, behavior: 'smooth' });
}

/**
 * 删除自己的打卡（二次确认后调接口并刷新当前页）
 * @param {Object} c
 */
async function remove_checkin(c) {
    try {
        await ElMessageBox.confirm('删除后不可恢复，确定删除这条打卡吗？', '删除打卡', {
            type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
        });
    } catch { return; }
    try {
        await api_checkin.remove(c.id);
        ElMessage.success('已删除');
        load_profile(false);
    } catch { /* 拦截器已提示 */ }
}

/**
 * 删除自己的动态（软删除）
 * @param {Object} p
 */
async function remove_post(p) {
    try {
        await ElMessageBox.confirm('删除后该动态不再展示，确定删除吗？', '删除动态', {
            type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
        });
    } catch { return; }
    try {
        await api_post.remove(p.id);
        ElMessage.success('已删除');
        load_profile(false);
    } catch { /* 拦截器已提示 */ }
}

// 同路由不同 Tab（如从「我的」点「我的动态」进入）也要切换板块并重载
watch(() => route.query.tab, (v) => {
    const next = ['reviews', 'checkins', 'posts'].includes(String(v)) ? String(v) : 'reviews';
    if (next !== active_tab.value) {
        active_tab.value = next;
        load_profile(true);
    }
});

// 主页间跳转（/user/1 → /user/2）组件复用，监听参数变化重载
watch(() => route.params.id, (v, old) => {
    if (v && v !== old && route.name === 'user-profile') {
        active_tab.value = ['reviews', 'checkins', 'posts'].includes(String(route.query.tab)) ? String(route.query.tab) : 'reviews';
        user.value = null;
        title.value = null;
        reviews.value = [];
        checkins.value = [];
        posts.value = [];
        load_profile(true);
    }
});

onMounted(() => load_profile(true));
</script>

<style scoped>
/* ========== 名片区 ========== */
.hero {
    position: relative;
    padding: var(--sp-5) var(--sp-5);
    background: linear-gradient(135deg, #FFFCF3 0%, #FBF3DC 58%, #F7E9C6 100%);
    overflow: hidden;
}
.hero::after {
    content: '';
    position: absolute;
    top: -70px;
    right: -40px;
    width: 200px;
    height: 200px;
    border-radius: var(--radius-circle);
    background: radial-gradient(circle, rgba(232, 168, 56, .22) 0%, rgba(232, 168, 56, 0) 70%);
    pointer-events: none;
}
.hero-main { position: relative; z-index: 1; display: flex; align-items: center; gap: var(--sp-4); }
.hero-avatar { flex-shrink: 0; }
.hero-id { flex: 1; min-width: 0; }
.nick-row { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
.nick { margin: 0; font-size: var(--text-lg); font-weight: 800; letter-spacing: .5px; color: var(--ink); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cert-tag { font-size: var(--text-xs); font-weight: 700; color: var(--paper); background: var(--brand); padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-6); flex-shrink: 0; }
.title-pill { font-size: var(--text-xs); font-weight: 700; color: var(--ink-3); background: rgba(255, 255, 255, .72); border: 1px solid rgba(138, 106, 58, .22); padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-pill); flex-shrink: 0; }
.title-pill.max { color: #B4541E; border-color: rgba(180, 84, 30, .3); }
.meta-row { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); }
.meta { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.meta-dot { width: 3px; height: 3px; border-radius: var(--radius-circle); background: var(--ink-2); opacity: .5; }

.hero-ops { display: flex; flex-direction: column; gap: var(--sp-2); flex-shrink: 0; }
.op-btn { display: inline-flex; align-items: center; justify-content: center; min-width: 92px; height: var(--control-height-sm); padding: 0 var(--sp-4); font-size: var(--text-xs); font-weight: 700; border-radius: var(--radius-sm); cursor: pointer; text-decoration: none; transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out); }
.op-btn.follow { border: 1px solid var(--brand); background: var(--brand); color: var(--paper); }
.op-btn.follow.on { background: var(--paper); border-color: var(--line); color: var(--ink-2); }
.op-btn.follow:disabled { opacity: .55; cursor: not-allowed; }
.op-btn.msg { border: 1px solid var(--line); background: rgba(255, 255, 255, .6); color: var(--ink); }
.op-btn.msg:hover { background: #FBF3DC; }
.op-btn.edit { border: 1px solid var(--brand); background: var(--brand); color: var(--paper); }
.op-btn.share { border: 1px solid rgba(138, 106, 58, .28); background: rgba(255, 255, 255, .72); color: #6B5A44; }
.op-btn.share:hover { background: #fff; color: var(--ink); }

/* ========== 侧栏数据卡 ========== */
.stat-card { padding: var(--sp-1) var(--sp-2); }
.stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-hair) var(--sp-1); }
.stat { text-align: center; padding: var(--sp-3) var(--sp-1); }
.stat b { display: block; font-size: var(--text-base); font-weight: 800; color: var(--ink); line-height: var(--leading-base); }
.stat b.dim { color: var(--ink-2); opacity: .55; }
.stat span { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); font-weight: 400; }
/* 关注 / 粉丝可点：整格热区 + 淡金反馈，其余指标保持静态 */
.stat.link { cursor: pointer; border-radius: var(--radius-sm); transition: background var(--dur-fast) var(--ease-out); }
.stat.link:hover, .stat.link:focus-visible { background: #FBF3DC; outline: none; }

.title-card { padding: var(--sp-4) var(--sp-4); margin-top: var(--sp-3); }
.tc-head { display: flex; align-items: baseline; justify-content: space-between; }
.tc-name { font-size: var(--text-sm); font-weight: 800; color: var(--ink); }
.tc-lv { font-size: var(--text-xs); color: var(--ink-3); font-weight: 700; }
.tc-bar { height: 6px; margin-top: var(--sp-3); background: #F1E4C8; border-radius: var(--radius-pill); overflow: hidden; }
.tc-bar i { display: block; height: 100%; background: linear-gradient(90deg, #F0B429, var(--brand)); border-radius: var(--radius-pill); }
.tc-foot { margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; line-height: var(--leading-xs); }

/* ========== 三板块 Tab ========== */
.tabs { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.tab { display: inline-flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-4); border: 1px solid var(--line); border-radius: var(--radius-pill); background: var(--paper); color: var(--ink-2); font-size: var(--text-sm); font-weight: 600; cursor: pointer; transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out); }
.tab em { font-style: normal; font-size: var(--text-xs); color: var(--ink-3); font-weight: 700; }
.tab.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }
.tab.on em { color: rgba(255, 253, 245, .82); }

/* ========== 点评流 ========== */
.skel { margin-bottom: var(--sp-3); }
.skel-list .skeleton { height: 128px; border-radius: var(--radius-12); background: var(--line); margin-bottom: var(--sp-3); }
.review-row { margin-bottom: var(--sp-3); cursor: pointer; transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out); }
.review-row:hover { transform: translateY(-1px); }
.r-head { display: flex; align-items: center; gap: var(--sp-2); }
.r-subject { font-size: var(--text-sm); font-weight: 700; color: var(--ink); }
.chip { flex-shrink: 0; }
.time { margin-left: auto; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.r-content { margin: var(--sp-2) 0 0; font-size: var(--text-sm); line-height: var(--leading-sm); font-weight: 400; white-space: pre-wrap; word-break: break-word; }
.r-imgs { display: flex; gap: var(--sp-2); margin-top: var(--sp-3); }
.r-imgs img { width: 78px; height: 78px; object-fit: cover; border-radius: var(--radius-sm); }
.r-foot { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-3); padding-top: var(--sp-3); border-top: 1px solid var(--line); font-size: var(--text-xs); }
.r-score { color: var(--star); font-weight: 700; }
.r-likes { display: inline-flex; align-items: center; gap: var(--sp-1); color: var(--ink-2); }
.like-img { width: var(--icon-sm); height: var(--icon-sm); object-fit: contain; opacity: .7; }

/* ========== 打卡卡 ========== */
.ck-card { margin-bottom: var(--sp-3); cursor: pointer; }
.ck-head { display: flex; align-items: center; gap: var(--sp-2); }
.ck-shop { font-size: var(--text-sm); font-weight: 700; color: var(--ink); }
.self-tag { font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); background: var(--line); padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-6); }
.ck-dishes { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.ck-note { margin: var(--sp-3) 0 0; font-size: var(--text-sm); line-height: var(--leading-sm); white-space: pre-wrap; word-break: break-word; }
.del-btn { margin-left: auto; border: 0; background: none; color: var(--ink-3); font-size: var(--text-xs); cursor: pointer; }
.del-btn:hover { color: var(--bad); }

/* ========== 动态卡 ========== */
.dyn-card { margin-bottom: var(--sp-4); cursor: pointer; }
.dyn-content { margin: 0; font-size: var(--text-sm); line-height: var(--leading-sm); letter-spacing: .1px; white-space: pre-wrap; word-break: break-word; }
/* 动态配图：统一圆角并和正文留出呼吸感 */
.dyn-card :deep(.ms) { margin-top: var(--sp-3); border-radius: var(--radius-16); overflow: hidden; background: #F4EDE0; }
.dyn-imgs { display: flex; gap: var(--sp-2); margin-top: var(--sp-3); }
.dyn-imgs img { width: 92px; height: 92px; object-fit: cover; border-radius: var(--radius-12); }
.dyn-foot { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--line); }
.dyn-foot .time { margin-left: 0; }
.vis-chip { font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); background: var(--line); border-radius: var(--radius-6); padding: var(--sp-hair) var(--sp-2); }

/* 引用块 */
.refs { margin-top: var(--sp-3); }
.refs-head { display: flex; align-items: baseline; gap: var(--sp-2); margin-bottom: var(--sp-1); }
.refs-title { font-size: var(--text-xs); font-weight: 800; color: var(--ink); }
.refs-count { font-size: var(--text-xs); color: var(--ink-3); }
/* 一行内左右横滑 */
.refs-body { position: relative; }
.refs-track { display: flex; gap: var(--sp-2); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; -webkit-overflow-scrolling: touch; cursor: grab; user-select: none; }
.refs-track::-webkit-scrollbar { display: none; }
.refs-track.dragging { cursor: grabbing; }
.ref-item { display: flex; align-items: center; gap: var(--sp-2); flex: 0 0 100%; width: 100%; padding: var(--sp-2) var(--sp-2); border: 1px solid var(--line); border-radius: var(--radius-12); background: var(--page); text-align: left; cursor: pointer; box-sizing: border-box; }
.ref-item:hover { background: var(--brand-light); border-color: var(--brand); }
/* 多地点：右侧留出翻页按钮的位置，避免压住文字 */
.refs-body.multi .ref-item { padding-right: var(--sp-6); }
.refs-next {
    position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
    width: 24px; height: 24px; padding: 0;
    display: flex; align-items: center; justify-content: center;
    border-radius: var(--radius-circle);
    background: var(--paper); border: 1px solid var(--line);
    color: var(--brand-dark);
    box-shadow: 0 2px 6px rgba(140, 110, 60, .16);
    cursor: pointer; z-index: 1;
}
.refs-next:hover { background: var(--brand-light); border-color: var(--brand); }
.ref-thumb { width: 46px; height: 46px; flex-shrink: 0; border-radius: var(--radius-8); overflow: hidden; background: var(--paper); display: flex; align-items: center; justify-content: center; }
.ref-thumb img { width: 100%; height: 100%; object-fit: cover; pointer-events: none; -webkit-user-drag: none; }
.ref-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-hair); }
.ref-kind { font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); }
.ref-name { font-size: var(--text-xs); color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.empty-tip { text-align: center; color: var(--ink-2); padding: var(--sp-8) 0; }
.pager { display: flex; justify-content: center; margin-top: var(--sp-4); }

/* 自己访问时：当前板块已隐藏的提示条 */
.vis-note {
    display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap;
    margin-bottom: var(--sp-3); padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-xs); color: var(--ink-2);
    background: var(--page); border: 1px dashed var(--line); border-radius: var(--radius-sm);
}
.vis-note button { border: 0; background: none; color: var(--brand-dark); font-size: var(--text-xs); font-weight: 700; cursor: pointer; }

/* ========== 主页设置弹窗 ========== */
.vis-hint { font-size: var(--text-xs); line-height: var(--leading-xs); color: var(--ink-2); margin-bottom: var(--sp-4); }
.vis-row { display: flex; align-items: center; justify-content: space-between; padding: var(--sp-3) var(--sp-hair); }
.vis-row + .vis-row { border-top: 1px solid var(--line); }
.vis-name { font-size: var(--text-sm); font-weight: 600; }
.vis-quick { display: flex; gap: var(--sp-2); margin-top: var(--sp-4); }
.q-btn { flex: 1; height: var(--control-height-sm); border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--page); color: var(--ink-2); font-size: var(--text-xs); font-weight: 600; cursor: pointer; }
.q-btn:hover { background: var(--brand-light); color: var(--brand-dark); }

/* ========== 布局：移动端单列 ========== */
.layout { margin-top: var(--sp-3); }
.side { min-width: 0; }
.main { min-width: 0; margin-top: var(--sp-3); }

/* ========== 桌面端（≥769px）：侧栏 + 正文两栏，名片横排 ========== */
@media (min-width: 769px) {
    .page-wrap { max-width: 1080px; }
    .user-page { padding-top: var(--sp-2); }
    .hero { padding: var(--sp-5) var(--sp-6); }
    .hero-main { gap: var(--sp-5); }
    .hero-ops { flex-direction: row; align-items: center; }
    .op-btn { min-width: 100px; }
    .layout { display: grid; grid-template-columns: 268px minmax(0, 1fr); gap: var(--sp-5); align-items: start; margin-top: var(--sp-4); }
    .side { position: sticky; top: 16px; }
    .main { margin-top: 0; }
    .r-imgs img { width: 92px; height: 92px; }
}

/* ========== 移动端（≤768px）：名片纵向、按钮整行 ========== */
@media (max-width: 768px) {
    .hero-main { flex-wrap: wrap; }
    .hero-ops { flex-direction: row; width: 100%; margin-top: var(--sp-4); }
    .hero-ops .op-btn { flex: 1; min-width: 0; }
    .nick { font-size: var(--text-lg); }
}
</style>
