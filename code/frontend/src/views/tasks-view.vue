<template>
    <div class="page-wrap tk">
        <!-- 顶部返回头 -->
        <div class="topbar">
            <span class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="t-title">任务中心</b>
            <i class="t-hold"></i>
        </div>

        <!-- 1. 金币卡：余额来自后端真实流水 -->
        <div class="card coinpanel fade-up">
            <div class="coin-row">
                <b class="cp-title">赚金币</b>
                <div class="coin-num">
                    <img class="avatar-fix" src="/assets/icons/ill-coin.png" alt="金币" />
                    <b class="score-num">{{ coins }}</b>
                </div>
            </div>
            <p class="cp-tip">金币用于喂食与装扮解锁 · 每日 0 点刷新 · 领取后实时入账</p>
        </div>

        <!-- 2. 任务分类 Tab -->
        <div class="ttabs fade-up">
            <span :class="{ on: tab === 'daily' }" @click="tab = 'daily'">每日任务</span>
            <span :class="{ on: tab === 'grow' }" @click="tab = 'grow'">成长任务</span>
        </div>

        <!-- 3a. 每日任务 -->
        <template v-if="tab === 'daily'">
            <div class="card task fade-up" v-for="t in tasks.daily" :key="t.id">
                <span class="tico">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICONS[icon_of(t.action_type)]"></svg>
                </span>
                <div class="tinfo">
                    <b>{{ t.name }}</b>
                    <span class="tmeta">
                        <i class="coin">+{{ t.reward_coins }}</i>
                        <em>{{ desc_of(t.action_type) }}<template v-if="t.current > 0"> · {{ t.current }}/{{ t.target }}</template></em>
                    </span>
                </div>
                <span v-if="t.claimable" class="tbtn claim" @click="claim(t)">领取 +{{ t.reward_coins }}</span>
                <span v-else-if="t.claimed" class="tbtn done">已完成</span>
                <router-link v-else class="tbtn go" :to="route_of(t.action_type)">去完成</router-link>
            </div>
            <p class="list-tip">每日任务合计可得 {{ daily_total }} 金币 · 单项每日限领一次</p>
        </template>

        <!-- 3b. 成长任务 -->
        <template v-else>
            <div class="card task fade-up" v-for="g in tasks.growth" :key="g.id">
                <span class="tico">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICONS[icon_of(g.action_type)]"></svg>
                </span>
                <div class="tinfo">
                    <b>{{ g.name }}</b>
                    <span class="grow-bar"><i :style="{ width: pct(g) + '%' }"></i></span>
                    <span class="tmeta">
                        <i class="coin">+{{ g.reward_coins }}</i>
                        <em class="grow-val">{{ g.current }} / {{ g.target }}</em>
                    </span>
                </div>
                <span v-if="g.claimable" class="tbtn claim" @click="claim(g)">领取 +{{ g.reward_coins }}</span>
                <span v-else-if="g.claimed" class="tbtn done">已完成</span>
                <router-link v-else class="tbtn go" :to="route_of(g.action_type)">去完成</router-link>
            </div>
            <p class="list-tip">成长任务一次性达成，不可重复领取 · 与成就口径一致，同步推进成就进度</p>
        </template>

        <p v-if="!tasks.available && loaded" class="list-tip">任务服务暂不可用，请确认数据库已执行 006 迁移</p>
    </div>
</template>

<script setup>
/**
 * 任务中心（r78 修正）：
 * 全部改为后端真实任务接口（/me/tasks、/tasks/:id/claim），金币余额取金币流水，
 * 任务进度实时统计打卡/点评/喂食/收藏/互动/分享，领取后立刻入账并刷新。
 * 不再使用 localStorage 假数据，避免「任务已完成但金币/道具不到账」。
 */
import { ref, computed, onMounted, onActivated } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_task } from '../api';
import { useCoinStore } from '../stores/coin';

const router = useRouter();

// 自绘 SVG 图标表（打卡=日历勾、点评=星形笔、喂食=碗、收藏=书签、互动=气泡、分享=箭头）
const ICONS = {
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M8 3v4M16 3v4M3.5 9.5h17"/><path d="M9 14.5l2.2 2.2 4-4.5"/>',
    starpen: '<path d="M12 3.5l2.5 5.2 5.7.7-4.2 4 1.1 5.6-5.1-2.8-5.1 2.8 1.1-5.6-4.2-4 5.7-.7z"/>',
    bowl: '<path d="M4 11h16a8 8 0 01-16 0z"/><path d="M9 7c0-1.5 1-2 1-3M13 7c0-1.5 1-2 1-3"/>',
    mark: '<path d="M7 3.5h10a1 1 0 011 1V21l-6-3.5L6 21V4.5a1 1 0 011-1z"/>',
    chat: '<path d="M21 12a8 8 0 01-8 8H4l1.5-3.5A8 8 0 1121 12z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/>',
    up: '<path d="M12 15V4"/><path d="M8 7.5L12 3.5l4 4"/><path d="M5 12v6a2 2 0 002 2h10a2 2 0 002-2v-6"/>',
    heart: '<path d="M12 20s-7-4.5-9-9a5 5 0 019-3 5 5 0 019 3c-2 4.5-9 9-9 9z"/>',
    pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
    shirt: '<path d="M8.5 4L12 5.5 15.5 4l4.5 3.5-2.5 2.5-1.5-1V20h-8v-11l-1.5 1L4 7.5z"/>',
};

const ICON_BY_ACTION = { 1: 'cal', 2: 'starpen', 3: 'bowl', 4: 'mark', 5: 'chat', 6: 'up', 7: 'pin' };
/* 动作类型 → 一句话说明。
 * 长度控制在 10 个汉字内：任务行是「图标 + 标题 + 金币 + 说明 + 按钮」四段横排，
 * 390px 手机上说明超过这个长度会被省略号截断（2026-12-14 收紧）。 */
const DESC_BY_ACTION = {
    1: '完成一次每日签到',
    2: '发布一条有效点评',
    3: '福宝小屋投喂一次',
    4: '收藏任意菜品档口',
    5: '点赞评论回复一次',
    6: '发布一条美食动态',
    7: '到店探店打卡一次',
};
const tab = ref('daily');
const loaded = ref(false);
const tasks = ref({ available: true, daily: [], growth: [] });
const coin = useCoinStore();

/** 金币余额：唯一来源是 coin store（签到页/福宝页同步过来，任务页不另存副本） */
const coins = computed(() => coin.balance);
const daily_total = computed(() => (tasks.value.daily || []).reduce((s, t) => s + (Number(t.reward_coins) || 0), 0));

/** 动作类型 → 图标 */
function icon_of(action) { return ICON_BY_ACTION[action] || 'starpen'; }
/** 动作类型 → 说明 */
function desc_of(action) { return DESC_BY_ACTION[action] || '完成任务'; }
/* 动作类型 → 直达落点。
 * 「去完成」要一步到位，不能让人到了页面还要自己找入口：
 *   打卡 / 点评 → 点位列表（点进任意一家，详情页就有「打卡」和「写评价」两个按钮）
 *   喂食       → 福宝小屋
 *   收藏       → 搜索页（搜到菜/档口就能收藏；收藏页只列已收藏的，帮不上忙）
 *   互动       → 社区（点赞/评论都在动态上）
 *   分享       → 发动态 */
function route_of(action) {
    switch (Number(action)) {
        case 1: return { path: '/checkin' };        // 签到
        case 2: return { path: '/list' };           // 点评
        case 3: return { path: '/pet' };            // 喂食
        case 4: return { path: '/search' };         // 收藏：先搜到目标
        case 5: return { path: '/circle' };         // 互动
        case 6: return { path: '/post-publish' };   // 分享
        case 7: return { path: '/list' };           // 探店打卡（点位列表 → 详情页打卡）
        default: return { path: '/' };
    }
}
/** 成长任务百分比 */
function pct(g) { return g.target ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0; }

/**
 * 加载任务列表
 */
/**
 * 加载任务列表
 *
 * 页面在 keep-alive 里缓存，从「去完成」跳出去再回来时不会重新挂载。
 * 所以除了 onMounted，还要在 onActivated 里再拉一次——
 * 否则签到/点评完回到本页，进度和按钮状态还停在离开前的样子。
 */
async function load() {
    try {
        const data = await api_task.mine();
        tasks.value = data;
        coin.sync(data?.coin_balance);
    } catch {
        tasks.value = { available: false, daily: [], growth: [] };
    } finally {
        loaded.value = true;
    }
}

/**
 * 领取奖励：先用接口返回的余额即时更新（不等重载），再刷任务状态
 * @param {Object} t 任务行
 */
async function claim(t) {
    try {
        const data = await api_task.claim(t.id);
        ElMessage.success(`已领取 ${t.reward_coins} 金币`);
        coin.sync(data?.coin_balance ?? data?.balance);
        await load();
    } catch {
        await load();
    }
}

/**
 * 返回上一页
 */
function go_back() { router.back(); }

onMounted(load);
// 从「去完成」跳转回来时页面被 keep-alive 复用，这里补一次刷新
onActivated(load);
</script>

<style scoped>
/* 顶部返回头 */
.topbar { display: flex; align-items: center; justify-content: space-between; padding-top: var(--sp-3); min-height: 44px; }
.t-title { font-size: var(--text-base); font-weight: 700; letter-spacing: 0.5px; }
.t-hold { width: 40px; flex-shrink: 0; }
.icircle.back { color: var(--ink); }

/* 金币卡 */
.coinpanel { margin-top: var(--sp-3); }
.coin-row { display: flex; align-items: center; }
.cp-title { font-size: var(--text-base); }
.coin-num { margin-left: auto; display: flex; align-items: center; gap: var(--sp-2); }
.coin-num img { width: 24px; height: 24px; object-fit: contain; }
.coin-num b { font-size: var(--text-xl); color: #B85A2A; }
.cp-tip { font-size: var(--text-xs); color: var(--ink-2); margin: var(--sp-1) 0 0; }

/* 任务分类 Tab */
.ttabs { display: flex; gap: var(--sp-5); padding: var(--sp-4) var(--sp-hair) 0; }
.ttabs span { font-size: var(--text-sm); color: var(--ink-2); font-weight: 600; position: relative; padding-bottom: var(--sp-2); cursor: pointer; }
.ttabs span.on { color: var(--ink); font-weight: 800; }
.ttabs span.on::after { content: ''; position: absolute; left: 15%; right: 15%; bottom: 0; height: 2.5px; border-radius: var(--radius-2); background: var(--brand); }

/* 任务行 */
.task { margin-top: var(--sp-3); display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-4); }
.task + .task { margin-top: var(--sp-3); }

/* 行首图标：只放图标本体，金币改到信息行里（原先压在 26px 圆上会盖住图标） */
.tico { display: flex; align-items: center; flex-shrink: 0; color: var(--ink-3); }

/* 信息区：标题一行，金币 + 说明一行；金币是小徽标，不再撑高整行 */
.tinfo { flex: 1; min-width: 0; }
.tinfo b { display: block; font-size: var(--text-sm); font-weight: 700; line-height: var(--leading-sm); }
.tmeta {
    display: flex; align-items: center; gap: var(--sp-2);
    margin-top: var(--sp-1); min-width: 0;
}
.tmeta em {
    font-style: normal; min-width: 0;
    font-size: var(--text-xs); color: var(--ink-2);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tmeta .coin {
    flex-shrink: 0;
    font-style: normal;
    font-size: var(--text-xs); font-weight: 800; color: #5C3A00;
    background: #E8B93C; padding: 0 var(--sp-1);
    border-radius: var(--radius-4);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.tinfo { flex: 1; min-width: 0; }

/* 成长任务进度条 */
.grow-bar { height: 5px; border-radius: var(--radius-8); background: #EDE0C2; overflow: hidden; margin-top: var(--sp-2); }
.grow-bar i { display: block; height: 100%; background: linear-gradient(90deg, #E8B93C, var(--star)); border-radius: var(--radius-8); transition: width var(--dur-slow) var(--ease-out); }
.grow-val { font-variant-numeric: tabular-nums; }

/* 操作按钮：三态各有明确视觉
   - 去完成：品牌实底，可点，跳转
   - 领取：品牌实底 + 金额，点了直接入账
   - 已完成：灰底无边框、不可点，和「去完成」形成明显对比 */
.tbtn {
    flex-shrink: 0; font-size: var(--text-xs); font-weight: 800;
    padding: var(--sp-2) var(--sp-4); border-radius: var(--radius-sm);
    text-decoration: none; white-space: nowrap;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tbtn.go, .tbtn.claim { background: var(--brand); color: var(--paper); cursor: pointer; }
.tbtn.go:hover, .tbtn.claim:hover { background: var(--brand-dark); }
.tbtn.go:active, .tbtn.claim:active { transform: translateY(1px); }
.tbtn.done { background: transparent; color: var(--ink-3); cursor: default; }
.tbtn.done::before { content: '✓ '; }

/* 列表底部提示 */
.list-tip { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin: var(--sp-3) 0 0; }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 整页限宽 760 居中：任务行保持单列列表形态，不做双列 */
    .page-wrap.tk { max-width: 760px; }
    /* 金币卡与任务行桌面字号放大一档 */
    .coin-num b { font-size: var(--text-2xl); }
    .tinfo b { font-size: var(--text-sm); }
    .tinfo > span { font-size: var(--text-xs); }
    .tbtn { font-size: var(--text-xs); padding: var(--sp-2) var(--sp-5); }
}
</style>
