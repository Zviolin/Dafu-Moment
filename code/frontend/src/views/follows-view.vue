<template>
    <div class="page-wrap follows-page">
        <!-- 标题行：返回 + 居中标题 -->
        <PageHeader title="关注与粉丝" />

        <!-- 分类 Tab：可点击切换（修改说明 C19） -->
        <div class="utabs">
            <span :class="{ on: active_tab === 'follow' }" @click="switch_tab('follow')">关注 {{ follow_list.length }}</span>
            <span :class="{ on: active_tab === 'fans' }" @click="switch_tab('fans')">粉丝 {{ fans_list.length }}</span>
        </div>

        <!-- 用户列表：关注分栏 -->
        <div v-if="active_tab === 'follow'" class="user-list card fade-up">
            <div v-for="(u, i) in follow_list" :key="u.id" class="urow" :style="{ animationDelay: `${i * 0.04}s` }">
                <img class="avatar-fix uav" :src="u.avatar" alt="头像" />
                <div class="uinfo">
                    <div class="uname">
                        <!-- 昵称独立包裹：不换行 + 溢出省略，避免被认证签挤压成竖排一字一行 -->
                        <span class="uname-txt">{{ u.name }}</span>
                        <span v-if="u.verified" class="vbadge">校内已认证</span>
                    </div>
                    <div class="uintro">{{ u.intro }}</div>
                </div>
                <!-- 已关注 → 点击取关变「关注」，再点可重新关注 -->
                <button class="ubtn" :class="u.followed ? 'following' : 'back'" @click="toggle_follow(u)">
                    {{ u.followed ? '已关注' : '关注' }}
                </button>
            </div>
            <div v-if="!follow_list.length" class="empty-row">{{ loading ? '加载中…' : '还没有关注的人' }}</div>
        </div>

        <!-- 用户列表：粉丝分栏 -->
        <div v-else class="user-list card fade-up">
            <div v-for="(u, i) in fans_list" :key="u.id" class="urow" :style="{ animationDelay: `${i * 0.04}s` }">
                <img class="avatar-fix uav" :src="u.avatar" alt="头像" />
                <div class="uinfo">
                    <div class="uname">
                        <span class="uname-txt">{{ u.name }}</span>
                        <span v-if="u.verified" class="vbadge">校内已认证</span>
                    </div>
                    <div class="uintro">{{ u.intro }}</div>
                </div>
                <!-- 回关 → 已关注（看别人主页时不再显示「已互关」，避免语义错位） -->
                <button class="ubtn" :class="u.mutual ? 'mutual' : 'back'" @click="toggle_mutual(u)">
                    {{ u.mutual ? (is_own_page ? '已互关' : '已关注') : '回关' }}
                </button>
            </div>
            <div v-if="!fans_list.length" class="empty-row">{{ loading ? '加载中…' : '还没有粉丝' }}</div>
        </div>

        <div class="foot-hint">点击「已关注」取消关注 · 取关后其内容将移出你的关注流</div>
    </div>
</template>

<script setup>
/**
 * 关注与粉丝（/follows、/user/:id/follows）：对齐 P34 原型 + 修改说明 C19
 * - 列表、关注态、互关态全部来自后端 follow_relation（唯一事实源）
 * - /follows 看自己；/user/:id/follows 看任意用户（我的主页、他人主页均可直达）
 * - route.query.tab === 'fans' 时初始定位粉丝分栏
 * - 关注/取关/回关都调后端接口后回读列表，不再用 localStorage 造状态
 */

import PageHeader from '../components/page-header.vue';
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api_follow } from '../api';

const route = useRoute();
const router = useRouter();

const active_tab = ref('follow');
const loading = ref(false);
const follow_list = ref([]);
const fans_list = ref([]);
/** 当前是否「我的关注与粉丝」；false 表示在看别人主页的列表 */
const is_own_page = computed(() => !route.params.id);

/** 头像：优先对象存储 key，其次旧数字头像，最后回落默认图 */
function avatar_of(u) {
    if (u.avatar_object_key) return `/img/${u.avatar_object_key}`;
    if (typeof u.avatar === 'string' && u.avatar) return u.avatar;
    return '/assets/avatar-user.png';
}

function shape_follow(r) {
    return {
        id: Number(r.user_id),
        name: r.nickname || `用户${r.user_id}`,
        avatar: avatar_of(r),
        verified: !!r.fzu_verified,
        intro: r.intro || '大福食刻用户',
        followed: !!(r.viewer_followed ?? r.followed),
    };
}

function shape_fan(r) {
    return {
        id: Number(r.user_id),
        name: r.nickname || `用户${r.user_id}`,
        avatar: avatar_of(r),
        verified: !!r.fzu_verified,
        intro: r.intro || '大福食刻用户',
        mutual: !!(r.viewer_followed ?? r.mutual),
    };
}

/** 从后端回读关注 / 粉丝列表；接口不可用时展示空态，不回退演示假数据 */
async function load_relation() {
    loading.value = true;
    try {
        const uid = Number(route.params.id);
        const d = uid ? await api_follow.of_user(uid) : await api_follow.mine();
        follow_list.value = (Array.isArray(d && d.following) ? d.following : []).map(shape_follow);
        fans_list.value = (Array.isArray(d && d.followers) ? d.followers : []).map(shape_fan);
    } catch {
        follow_list.value = [];
        fans_list.value = [];
    } finally {
        loading.value = false;
    }
}

function switch_tab(k) {
    active_tab.value = k;
}

function go_back() {
    router.back();
}

/** 关注 / 取关：写后端后回读，保证两栏计数与互关标记一致 */
async function toggle_follow(u) {
    try {
        if (u.followed) await api_follow.unfollow(u.id);
        else await api_follow.follow(u.id);
        await load_relation();
    } catch { /* 拦截器已提示；本地状态不动 */ }
}

/** 回关 / 已互关：取消互关走取关，重新互关走关注 */
async function toggle_mutual(u) {
    try {
        if (u.mutual) await api_follow.unfollow(u.id);
        else await api_follow.follow(u.id);
        await load_relation();
    } catch { /* 拦截器已提示；本地状态不动 */ }
}

onMounted(async () => {
    // C19：支持 ?tab=fans 直达粉丝分栏
    if (route.query.tab === 'fans') active_tab.value = 'fans';
    await load_relation();
});

// 同一个列表组件在 /user/1/follows → /user/2/follows 间复用时要重新拉取
watch(() => route.params.id, () => {
    if (route.name === 'user-follows') load_relation();
});
</script>

<style scoped>
/* 标题行：返回浮钮 + 居中标题 + 1px 下描边 */
/* 返回键：独立类名，避免与粉丝分栏「回关」按钮的 .back 冲突（曾导致回关按钮被绝对定位到头像下方） */
.title { font-size: var(--text-base); font-weight: 700; }

/* 分类 Tab：两栏均分居中，琥珀下划指示 */
.utabs { display: flex; }
.utabs span {
    flex: 1;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--ink-2);
    font-weight: 600;
    padding: var(--sp-3) 0;
    position: relative;
    border-bottom: 1px solid var(--line);
    cursor: pointer;
}
.utabs span.on { color: var(--ink); font-weight: 800; }
.utabs span.on::after {
    content: '';
    position: absolute;
    left: 38%; right: 38%; bottom: 0;
    height: 2.5px;
    border-radius: var(--radius-2);
    background: var(--brand);
}

/* 用户列表：行间虚线分隔，行高留白充足 */
.user-list { margin-top: var(--sp-5); padding: var(--sp-1) 0; }
.urow {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-4) var(--sp-4);
}
.urow + .urow { border-top: 1px dashed var(--line); }
.uav { width: 44px; height: 44px; border-radius: var(--radius-circle); }
.uinfo { flex: 1; min-width: 0; }
/* 昵称行：允许认证签换行到下一行，但昵称本身永不折行（防竖排一字一行） */
.uname { font-size: var(--text-sm); font-weight: 700; display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
.uname-txt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.uintro { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* 校内已认证小签 */
.vbadge {
    font-size: var(--text-xs);
    color: var(--brand);
    border: 1px solid var(--brand);
    padding: 1px var(--sp-2);
    border-radius: var(--radius-6);
    font-weight: 700;
    flex-shrink: 0;
}

/* 关系小按钮：微圆角三态 */
.ubtn {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: 700;
    padding: var(--sp-2) var(--sp-4);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.ubtn.following { border: 1px solid var(--line); color: var(--ink-2); background: var(--paper); }
.ubtn.back { border: 1px solid var(--brand); color: var(--brand); background: var(--paper); }
.ubtn.back:hover { background: var(--brand-light); }
.ubtn.mutual { border: none; background: #EDE0C2; color: var(--ink-3); }

.foot-hint { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-5); }
.empty-row { text-align: center; font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-6) var(--sp-4); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 用户卡桌面改 3 列网格：整卡仍是一个卡面，内部用户行分列排布
       列数上限锁 3：内容列宽 1032px，4 列后单列仅 250px，
       昵称会被「校内已认证」签挤成竖排一字一行 */
    .user-list {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--sp-1) var(--sp-4);
        padding: var(--sp-4) var(--sp-4);
        margin-top: var(--sp-6);
    }
    /* 行间虚线基于 DOM 相邻选择器，分列后视觉错乱，网格内取消改用留白 */
    .urow + .urow { border-top: none; }
    /* 单个用户行加淡金悬浮反馈与圆角，强化可点区 */
    .urow { border-radius: var(--radius-sm); transition: background var(--dur-fast) var(--ease-out); }
    .urow:hover { background: #FBF3DC; }
    /* 桌面端字号放大一档，昵称与简介更易读 */
    .uname { font-size: var(--text-sm); }
    .uintro { font-size: var(--text-xs); }
    /* 底部提示与卡片拉开呼吸感 */
    .foot-hint { margin-top: var(--sp-5); font-size: var(--text-xs); }
}

/* ===== 桌面适配二档（≥1200）===== */
@media (min-width: 1200px) {
    /* 超宽屏：内容列宽受 .page-wrap 上限约束（仍 1032px），
       保持 3 列仅加大列间距；不再改 4 列，避免昵称被压窄 */
    .user-list { gap: var(--sp-2) var(--sp-5); }
}
</style>
