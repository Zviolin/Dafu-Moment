<template>
    <div class="page-wrap detail-page">
        <!-- 加载/失败兜底 -->
        <div v-if="failed" class="empty-tip card">这条内容走丢了，回社区看看别的吧</div>

        <template v-else-if="post">
            <!-- 1. 顶部作者栏：返回 / 头像 / 昵称+认证签 / 关注钮 / 分享 -->
            <div class="authorbar">
                <button class="icircle" aria-label="返回" @click="go_back">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
                </button>
                <img class="avatar-fix av" :src="post.avatar" alt="头像" />
                <div class="who">
                    <div class="name">{{ post.author }}</div>
                    <div class="time">
                        {{ post.time }}
                        <span v-if="post.visibility > 1" class="vis-badge">{{ post.visibility === 2 ? '仅关注可见' : '仅自己可见' }}</span>
                    </div>
                </div>
                <button v-if="can_edit" class="edit-btn del-btn" @click="del_post">删除</button>
            </div>

            <!-- 2. 通栏大图 / 宫格 -->
            <media-swiper v-if="post.media && post.media.length" :media="post.media" size-mode="max" rounded />

            <!-- 3. 正文区：正文 + 多维评分（按场景显示适用维度） -->
            <div class="body-sec fade-up">
                <p class="content">{{ post.content }}</p>

                <div v-if="dim_rows.length" class="dims">
                    <div v-for="d in dim_rows" :key="d.name" class="dim">
                        <span class="dim-name">{{ d.name }}</span>
                        <span class="stars">
                            <svg v-for="i in 5" :key="i" viewBox="0 0 24 24" width="16" height="16" :class="{ on: i <= Math.round(d.value) }"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" /></svg>
                        </span>
                        <b class="score-num dim-val">{{ d.value }}</b>
                    </div>
                </div>

                <div v-if="post.overall" class="overall">
                    <span class="ol-label">TA 的总评</span>
                    <span class="chip">{{ post.scene === '外卖' ? '外卖配送' : '堂食体验' }}</span>
                    <b class="score-num ol-score">★ {{ post.overall }}</b>
                </div>

                <!-- 引用块：地点合集卡（图片 + 名称），一行内左右横滑 -->
                <div v-if="post.refs && post.refs.length" class="refs">
                    <div class="refs-head">
                        <span class="refs-title">地点合集</span>
                        <span class="refs-count">共 {{ post.refs.length }} 个地点</span>
                    </div>
                <div class="refs-body" :class="{ multi: post.refs.length > 1 }">
                    <div
                        class="refs-track"
                        @pointerdown="refs_down" @pointermove="refs_move" @pointerup="refs_up" @pointercancel="refs_up"
                        @click.capture="refs_click"
                    >
                        <button v-for="(r, ri) in post.refs" :key="`${r.kind}-${r.id}`" class="ref-item" @click="go_ref(r)">
                            <span class="ref-thumb">
                                <img v-if="ref_img(ri)" :src="ref_img(ri)" alt="" loading="lazy" />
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
                        v-if="post.refs.length > 1" class="refs-next"
                        aria-label="查看下一个地点" @click.stop="scroll_refs"
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7" /></svg>
                    </button>
                </div>
                </div>

                <div v-if="post.topics.length" class="topics">
                    <span v-for="t in post.topics" :key="t" class="chip">{{ t }}</span>
                </div>
            </div>

            <!-- 4. 互动条：点赞 / 评论 / 举报 / 分享 -->
            <div class="interact card fade-up">
                <span class="op" :class="{ on: liked }" @click="toggle_like">
                    <img class="like-img" src="/assets/icons/icon-like.png" alt="赞" /><i class="score-num">{{ like_count }}</i>
                </span>
                <span class="op" @click="focus_input">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-8 8H4l2.2-3.3A8 8 0 1 1 21 12z" /></svg>
                    <i class="score-num">{{ comment_total }}</i>
                </span>
                <span class="op" @click="go_report">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4" /><path d="M5 5h13l-2.5 4L18 13H5" /></svg>
                    <i>举报</i>
                </span>
                <span class="op" @click="share_open = true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="6" cy="12" r="2.6" /><circle cx="17" cy="5.5" r="2.6" /><circle cx="17" cy="18.5" r="2.6" /><path d="M8.3 10.8l6.4-4M8.3 13.2l6.4 4" /></svg>
                    <i>分享</i>
                </span>
            </div>

            <!-- 5. 评论区 -->
            <div ref="cmt_sec" class="cmt-sec">
                <div class="cmt-head">
                    <b>评论 · {{ comment_total }}</b>
                    <span>按时间</span>
                </div>
                <div class="hairline"></div>

                <div v-for="c in comments" :key="c.id" class="cmt-card card fade-up">
                    <div class="crow">
                        <img class="avatar-fix cav" :src="c.avatar" alt="头像" />
                        <b class="cname">{{ c.author }}</b>
                        <span class="ctime">{{ c.time }}</span>
                    </div>
                    <p class="ccontent">{{ c.content }}</p>
                </div>

                <div v-if="comments.length === 0" class="cmt-empty">还没有评论，来说第一句吧</div>
            </div>

            <!-- 底部留白，避让固定输入条 -->
            <div class="bottom-space"></div>
        </template>

        <!-- 分享弹窗：可复制链接（对齐修改说明 C7 形态） -->
        <el-dialog v-model="share_open" title="分享给同学" width="320px">
            <el-input :model-value="share_link" readonly />
            <template #footer>
                <el-button type="primary" @click="copy_link">复制链接</el-button>
            </template>
        </el-dialog>

        <!-- 底部固定评论输入条（登录后可发） -->
        <div class="cmt-bar">
            <img class="avatar-fix mav" :src="my_avatar" alt="我" />
            <input
                ref="input_ref" v-model="draft" class="cmt-input" type="text"
                placeholder="说点什么…" maxlength="300" @keyup.enter="send_comment"
            />
            <button class="send-btn" @click="send_comment">发送</button>
        </div>
    </div>
</template>

<script setup>
/**
 * 点评详情（/post/:id）：对齐 P11 原型
 * - 作者头（头像/昵称/校内已认证签/关注钮）、多维评分（按场景显示适用维度）、正文、图片
 * - 互动条：点赞可切换 / 收藏 / 评论数 / 举报 → /report / 分享 → 复制链接弹窗
 * - 评论列表 + 底部固定评论输入条（登录后可发）
 * - 数据：动态 id 形如 p-12 走 /posts/12；点评为纯数字 id 走 /reviews/12
 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_review, api_post } from '../api';
import { invalidate_page } from '../utils/page-cache';
import { useAuthStore } from '../stores/auth';
import { img_url, time_ago } from '../utils/format';
import { site_origin } from '../utils/asset-base';
import { copy_text } from '../utils/clipboard';
import MediaSwiper from '../components/media-swiper.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const post = ref(null);
const failed = ref(false);
const liked = ref(false);
const like_count = ref(0);
const comments = ref([]);
// 评论总数以接口 total 为准（列表可能被截断，不能用 comments.length 冒充）
const comment_total = ref(0);
const draft = ref('');
const input_ref = ref(null);
const cmt_sec = ref(null);
const share_open = ref(false);
// 数据来源标记：来自接口的点评 id（评论/点赞走真实接口）
const review_id = ref(null);
// 动态 id：来自 /posts/{id}（点评圈会以 p-{id} 形式跳转）
const post_id = ref(null);

/** 维度定义：口味/份量/包装通用；排队体验堂食适用、配送速度外卖适用 */
const DIM_DEFS = [
    { key: 'taste', name: '口味' },
    { key: 'portion', name: '份量' },
    { key: 'package', name: '包装' },
    { key: 'queue', name: '排队体验' },
    { key: 'delivery', name: '配送速度' },
];

/** 我的头像（评论输入条展示） */
const my_avatar = '/assets/avatar-user.png';
/** 分享链接（History 路由，直接拼当前页地址） */
const share_link = computed(() => `${site_origin()}/post/${route.params.id}`);

/** 是否作者本人（仅动态可删除；点评删除在「我的点评」进行） */
const can_edit = computed(() => !!post_id.value && !!auth.user && Number(post.value?.author_id) === Number(auth.user.id));

/**
 * 删除动态：二次确认 → api_post.remove → 回社区
 */
async function del_post() {
    try {
        await ElMessageBox.confirm(
            '删除后不可恢复，相关评论与点赞也会一并移除。',
            '删除这条动态？',
            { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' }
        );
    } catch { return; }
    try {
        await api_post.remove(post_id.value);
    } catch {
        return;
    }
    ElMessage.success('已删除');
    invalidate_page('/circle');
    router.replace('/circle');
}

/** 适用维度行：堂食不显示配送速度，外卖不显示排队体验 */
const dim_rows = computed(() => {
    const p = post.value;
    if (!p) return [];
    const scene = p.scene || '堂食';
    return DIM_DEFS
        .filter((d) => (scene === '外卖' ? d.key !== 'queue' : d.key !== 'delivery'))
        .map((d) => ({ name: d.name, value: Number(p.scores?.[d.key]) || 0 }))
        .filter((d) => d.value > 0);
});

/**
 * 头像/图片地址归一：对象键走 /img 代理，站内路径与完整链接原样返回
 * @param {string|null} key
 * @returns {string}
 */
function avatar_url(key) {
    if (!key) return '/assets/avatar-user.png';
    const s = String(key);
    if (s.startsWith('/') || s.startsWith('http')) return s;
    return `/img/${s}`;
}

/**
 * 加载详情：
 * - 动态 id 形如 p-12（点评圈跳转口径）→ /posts/12
 * - 点评 id 为纯数字 → /reviews/12
 * 两类都加载真实评论列表，未命中即失败态（无假数据兜底）
 */
async function load_post() {
    failed.value = false;
    const id = String(route.params.id || '');
    if (/^p-\d+$/.test(id)) {
        try {
            const d = await api_post.get(id.slice(2));
            if (d && d.id) {
                apply_post(d);
                await load_comments();
                return;
            }
        } catch { /* 接口不可用 → 失败态 */ }
    }
    if (/^\d+$/.test(id)) {
        try {
            const d = await api_review.get(id);
            if (d && d.id) {
                apply_review(d);
                await load_comments();
                return;
            }
        } catch { /* 接口不可用 → 失败态 */ }
    }
    failed.value = true;
}

/**
 * 将接口点评映射为详情数据
 * @param {Object} r
 */
function apply_review(r) {
    review_id.value = r.id;
    post_id.value = null;
    const scores = r.dimensionScores || {};
    post.value = {
        author: r.nickname || '福大同学',
        avatar: avatar_url(r.avatar_object_key),
        time: time_ago(r.createdAt),
        scene: Number(scores.delivery) > 0 ? '外卖' : '堂食',
        overall: Number(r.overallScore) || 0,
        content: r.content || '（纯图点评）',
        images: (r.images || []).slice(0, 3).map((k) => avatar_url(k)),
        topics: (r.tags || []).map((t) => `#${t}#`),
        scores,
    };
    comments.value = [];
    liked.value = !!r.liked;
    like_count.value = Number(r.likeCount) || 0;
}

/**
 * 将接口动态映射为详情数据（无评分维度，不展示星级）
 * @param {Object} p
 */
function apply_post(p) {
    post_id.value = p.id;
    review_id.value = null;
    post.value = {
        author: p.author?.nickname || '福大同学',
        avatar: avatar_url(p.author?.avatar_object_key),
        time: time_ago(p.created_at),
        scene: '动态',
        overall: 0,
        content: p.content || '（纯图动态）',
        images: (p.images || []).slice(0, 3).map((k) => avatar_url(k)),
        media: Array.isArray(p.media) ? p.media : (p.images || []).map((key) => ({ kind: 'image', key })),
        topics: (p.topics || []).map((t) => `#${t}#`),
        refs: Array.isArray(p.refs) ? p.refs : [],
        visibility: Number(p.visibility) || 1,
        author_id: Number(p.author?.id) || 0,
        scores: {},
    };
    comments.value = [];
    liked.value = !!p.liked;
    like_count.value = Number(p.like_count) || 0;
}

/**
 * 加载评论列表（点评/动态共用单层评论服务）
 */
async function load_comments() {
    try {
        const d = post_id.value
            ? await api_post.comments(post_id.value)
            : await api_review.comments(review_id.value);
        const rows = Array.isArray(d) ? d : (d && Array.isArray(d.list) ? d.list : []);
        comment_total.value = Number(d && d.total);
        if (!Number.isFinite(comment_total.value)) comment_total.value = rows.length;
        comments.value = rows.map((c) => ({
            id: c.id,
            author: c.nickname || '福大同学',
            avatar: avatar_url(c.avatar_object_key),
            content: c.content,
            time: time_ago(c.created_at),
        }));
    } catch { /* 评论接口不可用时保持空列表，不影响正文展示 */ }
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
 * @param {number} i - 引用下标
 * @returns {string}
 */
function ref_img(i) {
    const media = Array.isArray(post.value?.media) ? post.value.media : [];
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
 * 跳引用对象（打卡详情 / 点评详情 / 历史点位关联）
 * @param {Object} r
 */
function go_ref(r) {
    if (!r.url) return;
    router.push(r.url);
}

/**
 * 返回上一页
 */
function go_back() {
    router.back();
}

/* ===== 地点合集桌面拖拽横滑（移动端保留原生触摸滑动） ===== */
let refs_start_x = 0;
let refs_start_left = 0;
let refs_moved = false;

/**
 * 鼠标按下：记录起点并捕获指针，开启拖拽
 * @param {PointerEvent} e
 */
function refs_down(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = e.currentTarget;
    refs_start_x = e.clientX;
    refs_start_left = el.scrollLeft;
    refs_moved = false;
    el.classList.add('dragging');
    el.setPointerCapture?.(e.pointerId);
}

/**
 * 鼠标拖动：按位移反向滚动容器
 * @param {PointerEvent} e
 */
function refs_move(e) {
    const el = e.currentTarget;
    if (!el.classList.contains('dragging')) return;
    const dx = e.clientX - refs_start_x;
    if (Math.abs(dx) > 4) refs_moved = true;
    el.scrollLeft = refs_start_left - dx;
}

/**
 * 结束拖拽
 * @param {PointerEvent} e
 */
function refs_up(e) {
    e.currentTarget.classList.remove('dragging');
}

/**
 * 拖拽结束后拦截本次点击，避免误触跳转
 * @param {MouseEvent} e
 */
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
 * 聚焦底部评论输入条
 */
function focus_input() {
    // 评论入口先把评论区滚进视野，再聚焦输入条（长图文页直接 focus 会停在半空）
    cmt_sec.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input_ref.value?.focus();
}

/**
 * 去举报页
 */
function go_report() {
    router.push('/report');
}

/**
 * 复制分享链接到剪贴板
 */
async function copy_link() {
    const ok = await copy_text(share_link.value);
    if (!ok) { ElMessage.error('复制失败，请长按链接手动复制'); return; }
    share_open.value = false;
    ElMessage.success('链接已复制，快去发给同学吧');
}

/**
 * 点赞切换：动态走 api_post.like，点评走 api_review.like
 */
async function toggle_like() {
    if (!auth.is_login) {
        ElMessage.warning('登录后才能点赞');
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    try {
        if (post_id.value) {
            const d = await api_post.like(post_id.value);
            liked.value = !!d.liked;
            like_count.value = Number(d.like_count ?? d.likeCount) || 0;
            return;
        }
        if (review_id.value) {
            const d = await api_review.like(review_id.value);
            liked.value = !!d.liked;
            like_count.value = Number(d.likeCount ?? d.like_count) || 0;
            return;
        }
    } catch { /* 失败回落本地切换 */ }
    liked.value = !liked.value;
    like_count.value += liked.value ? 1 : -1;
}

/**
 * 发送评论：未登录先去登录；已登录写入服务端后重新拉取评论列表
 */
async function send_comment() {
    const text = draft.value.trim();
    if (!text) return;
    if (!auth.is_login) {
        ElMessage.warning('登录后才能评论');
        router.push({ path: '/login', query: { redirect: route.fullPath } });
        return;
    }
    if (!post.value) return;
    try {
        if (post_id.value) {
            await api_post.comment(post_id.value, { content: text });
        } else if (review_id.value) {
            await api_review.comment(review_id.value, { content: text });
        }
    } catch (e) {
        if (!e?.toast_shown) ElMessage.error(e?.message || '评论失败，请稍后再试');
        return;
    }
    draft.value = '';
    await load_comments();
}

onMounted(load_post);
</script>

<style scoped>
/* 作者栏：返回圆钮 + 头像 + 昵称 + 关注 */
.authorbar { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) 0 var(--sp-3); }
.av { width: 34px; height: 34px; border-radius: var(--radius-circle); }
.who { flex: 1; min-width: 0; }
.name { font-size: var(--text-sm); font-weight: 700; display: flex; align-items: center; gap: var(--sp-2); }
.time { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair); font-weight: 400; }
.vis-badge { margin-left: var(--sp-2); font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); background: var(--line); border-radius: var(--radius-4); padding: 1px var(--sp-2); }
.edit-btn {
    flex-shrink: 0;
    border: 1px solid var(--line);
    background: var(--paper);
    color: var(--ink-2);
    font-size: var(--text-xs);
    font-weight: 600;
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.edit-btn:hover { background: var(--brand-light); color: var(--brand-dark); }
.del-btn { color: #B4453B; border-color: #E8C9C4; }
.del-btn:hover { background: #FBEDEA; color: #A33A31; }

/* 通栏大图 / 宫格 */
.hero-grid { display: grid; gap: var(--sp-2); }
.hero-grid.n1 { grid-template-columns: 1fr; }
.hero-grid.n2 { grid-template-columns: 1fr 1fr; }
.hero-grid.n3 { grid-template-columns: repeat(3, 1fr); }
.hero-grid img { width: 100%; height: 150px; object-fit: cover; border-radius: var(--radius-sm); }
.hero-grid.n1 img { height: 190px; }

/* 正文区 */
.body-sec { padding-top: var(--sp-4); }
.content { margin: 0; font-size: var(--text-sm); line-height: var(--leading-sm); font-weight: 400; color: var(--ink); }

/* 多维评分：名称 + 五星 SVG + 分值 */
.dims { margin-top: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-3); }
.dim { display: flex; align-items: center; gap: var(--sp-3); }
.dim-name { width: 58px; flex-shrink: 0; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.stars { display: inline-flex; gap: var(--sp-hair); }
.stars svg { fill: var(--line); }
.stars svg.on { fill: var(--star); }
.dim-val { font-size: var(--text-sm); color: var(--brand-dark); }

/* 总评行 */
.overall { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-4); }
.ol-label { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.ol-score { font-size: var(--text-base); color: var(--star); }

.topics { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-3); }

/* 引用块：动态引用的打卡 / 点评 */
.refs { margin-top: var(--sp-3); }
.refs-head { display: flex; align-items: baseline; gap: var(--sp-2); margin-bottom: var(--sp-2); }
.refs-title { font-size: var(--text-xs); font-weight: 800; color: var(--ink); }
.refs-count { font-size: var(--text-xs); color: var(--ink-3); }
.refs-body { position: relative; }
/* 一行内左右横滑 */
.refs-track { display: flex; gap: var(--sp-2); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; -webkit-overflow-scrolling: touch; cursor: grab; user-select: none; }
.refs-track::-webkit-scrollbar { display: none; }
.refs-track.dragging { cursor: grabbing; }
.ref-item { display: flex; align-items: center; gap: var(--sp-3); flex: 0 0 100%; width: 100%; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--line); border-radius: var(--radius-12); background: var(--page); text-align: left; cursor: pointer; box-sizing: border-box; }
.ref-item:hover { background: var(--brand-light); border-color: var(--brand); }
/* 多地点：右侧留出翻页按钮的位置，避免压住文字 */
.refs-body.multi .ref-item { padding-right: var(--sp-6); }
.refs-next {
    position: absolute; right: 5px; top: 50%; transform: translateY(-50%);
    width: 24px; height: 24px; padding: 0;
    display: flex; align-items: center; justify-content: center;
    border-radius: var(--radius-circle);
    background: var(--paper); border: 1px solid var(--line);
    color: var(--brand-dark);
    box-shadow: 0 2px 6px rgba(140, 110, 60, .16);
    cursor: pointer; z-index: 1;
}
.refs-next:hover { background: var(--brand-light); border-color: var(--brand); }
.ref-thumb { width: 48px; height: 48px; flex-shrink: 0; border-radius: var(--radius-8); overflow: hidden; background: var(--paper); display: flex; align-items: center; justify-content: center; }
.ref-thumb img { width: 100%; height: 100%; object-fit: cover; pointer-events: none; -webkit-user-drag: none; }
.ref-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-hair); }
.ref-kind { font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); }
.ref-name { font-size: var(--text-xs); color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 互动条：无框卡一行五项 */
.interact {
    margin-top: var(--sp-4);
    display: flex;
    align-items: center;
    justify-content: space-around;
    padding: var(--sp-3) var(--sp-2);
}
.op { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); color: #5C4A2E; cursor: pointer; font-weight: 400; transition: color var(--dur-fast) var(--ease-out); }
.op i { font-style: normal; }
.op:hover { color: var(--brand-dark); }
.op .like-img { width: var(--icon-sm); height: var(--icon-sm); object-fit: contain; opacity: .55; filter: grayscale(1); transition: opacity var(--dur-fast) var(--ease-out), filter var(--dur-fast) var(--ease-out); }
.op.on { color: var(--brand-dark); font-weight: 700; }
.op.on .like-img { opacity: 1; filter: none; }

/* 评论区 */
.cmt-sec { margin-top: var(--sp-5); }
.cmt-head { display: flex; align-items: baseline; justify-content: space-between; }
.cmt-head b { font-size: var(--text-sm); font-weight: 700; }
.cmt-head span { font-size: var(--text-xs); color: var(--ink-2); }
.cmt-card { margin-top: var(--sp-3); padding: var(--sp-3) var(--sp-4); }
.crow { display: flex; align-items: center; gap: var(--sp-2); }
.cav { width: 24px; height: 24px; border-radius: var(--radius-circle); }
.cname { font-size: var(--text-xs); font-weight: 700; }
.ctime { margin-left: auto; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.ccontent { margin: var(--sp-2) 0 0; font-size: var(--text-xs); line-height: var(--leading-xs); color: #5C4A2E; font-weight: 400; }
.cmt-empty { text-align: center; font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-6) 0; }

.bottom-space { height: 84px; }

/* 底部固定评论输入条：抬升至 tabbar 上方（tabbar 高约 62px），避免被盖住 */
.detail-page { padding-bottom: var(--space-152); } /* 页尾让位 评论输入条 + tabbar */
.cmt-bar {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    width: 100%;
    max-width: none;
    background: var(--paper);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    z-index: 60;
}
.mav { width: 28px; height: 28px; border-radius: var(--radius-circle); }
.cmt-input {
    flex: 1;
    min-width: 0;
    height: 36px;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--page);
    padding: 0 var(--sp-3);
    font-size: var(--text-xs);
    color: var(--ink);
    outline: none;
    font-family: inherit;
}
.cmt-input::placeholder { color: var(--ink-2); }
.cmt-input:focus { border-color: var(--brand); }
.send-btn {
    flex-shrink: 0;
    height: var(--control-height-md);
    padding: 0 var(--sp-4);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--brand);
    color: var(--paper);
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out);
}
.send-btn:hover { background: var(--brand-dark); }

.empty-tip { text-align: center; color: var(--ink-2); padding: var(--sp-8) 0; }

@media (max-width: 768px) {
    .cmt-bar { bottom: calc(66px + env(safe-area-inset-bottom)); }
    .bottom-space { height: 150px; }
}

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 阅读宽度：780px 居中，正文与评论行宽更舒适（覆盖全局 1080） */
    .page-wrap { max-width: 780px; }
    /* 宫格大图：宽幅下加高保持图片视觉分量 */
    .hero-grid img { height: 200px; }
    .hero-grid.n1 img { height: 320px; }
    /* 评论输入条：与阅读列同宽；桌面无底部 tabbar，改为贴底悬浮圆角卡 */
    .cmt-bar { max-width: 780px; bottom: 20px; border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-soft); }
    /* 页尾让位：桌面无 tabbar，底部预留相应减小 */
    .detail-page { padding-bottom: var(--space-112); }
}
</style>
