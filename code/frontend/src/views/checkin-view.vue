<template>
    <div class="page-wrap signin-page">
        <!-- 顶部：返回 / 标题 / 金币余额 -->
        <div class="topbar">
            <span class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="t-title">每日签到</b>
            <span class="coin-balance"><i>金币</i>{{ coin.balance }}</span>
        </div>

        <!-- 签到主卡：7 天周期 + 今日奖励 + 签到按钮 -->
        <section class="sign-card fade-up">
            <div class="sc-glow" aria-hidden="true"></div>
            <div class="sc-head">
                <b>今日签到领金币</b>
                <span>连续签到 {{ CYCLE }} 天得大额金币</span>
            </div>
            <div class="sc-amount">
                <span class="coin">¥</span>
                <b class="score-num">{{ status.signed_today ? (status.today_reward || 0) : status.today_reward }}</b>
                <i>金币</i>
            </div>

            <!-- 7 天进度：已签勾选 / 今日高亮 / 第 7 天宝箱 -->
            <div class="cycle" role="list">
                <div v-for="c in status.cycle" :key="c.day" class="day" :class="c.state" role="listitem">
                    <span class="d">第{{ c.day }}天</span>
                    <span class="r">
                        <svg v-if="c.state === 'signed'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7" /></svg>
                        <template v-else>{{ c.day === CYCLE ? '宝箱' : c.reward }}</template>
                    </span>
                </div>
            </div>

            <button class="sign-btn" :disabled="status.signed_today || signing" @click="do_sign">
                {{ status.signed_today ? '今日已签到' : (signing ? '签到中…' : `立即签到 +${status.today_reward} 金币`) }}
            </button>
            <div class="sc-foot">已连续签到 <b>{{ status.streak || 0 }}</b> 天 · 累计 <b>{{ status.total_days || 0 }}</b> 天</div>
        </section>

        <!-- 签到联动：宠物道具 + 每日任务 -->
        <section class="link-card card fade-up">
            <div class="lc-title">签到联动</div>
            <div class="lc-row">
                <span class="lc-name">宠物投喂道具</span>
                <span class="lc-val">签到 +1</span>
            </div>
            <div class="lc-row">
                <span class="lc-name">每日签到任务</span>
                <span class="lc-val">进度 +1</span>
            </div>
            <button class="pet-btn" @click="$router.push('/pet')">去喂福宝 ›</button>
        </section>

        <p class="tip">签到与商家打卡相互独立：商家页「打卡」用于记录去过的店，不计入连续签到。</p>
    </div>
</template>

<script setup>
/**
 * 每日签到（/checkin）：参考短剧类 App 的签到卡形态
 * - 7 天周期：第 1-6 天每日 10 金币，第 7 天 50 金币；断签连续天数重置
 * - 签到联动：宠物投喂道具 +1、每日签到任务进度 +1（后端同一事务写入）
 * - 商家打卡已拆分为商家页一键动作，本页不再包含点位/菜品/照片/随笔表单
 */
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_signin } from '../api';
import { useCoinStore } from '../stores/coin';

const router = useRouter();

/** 周期天数（与后端 signin.service CYCLE_DAYS 一致） */
const CYCLE = 7;

/** 签到状态（接口返回；缺省为零值，避免首屏空指针） */
const status = ref({
    signed_today: false,
    streak: 0,
    cycle_day: 1,
    today_reward: 10,
    cycle: [],
    total_days: 0,
    coin_balance: 0,
});
const signing = ref(false);
const coin = useCoinStore();

/**
 * 拉取签到状态（顺带把余额同步进 coin store，任务中心/福宝页共用同一份）
 */
async function load_status() {
    try {
        status.value = await api_signin.status();
        coin.sync(status.value?.coin_balance);
    } catch { /* 拦截器已提示，保留零值兜底 */ }
}

/**
 * 今日签到：成功后刷新状态并提示金币与宠物道具
 */
async function do_sign() {
    if (signing.value || status.value.signed_today) return;
    signing.value = true;
    try {
        const d = await api_signin.sign();
        ElMessage.success(`签到成功，金币 +${d.reward_coins}`);
        // 接口已返回新余额，先即时更新，再回读完整状态
        coin.sync(d?.coin_balance);
        await load_status();
        ElMessage.info(`宠物投喂道具 +1（当前 ${d.pet_props} 个），每日签到任务已推进`);
    } catch (e) {
        // 409：今天已签（多端并发），回读状态同步按钮
        if (e?.response?.status === 409) await load_status();
    } finally {
        signing.value = false;
    }
}

/**
 * 返回上一页（无历史时回「我的」）
 */
function go_back() {
    if (window.history.state && window.history.state.back) router.back();
    else router.push('/me');
}

onMounted(load_status);
</script>

<style scoped>
/* 顶部栏 */
.topbar {
    display: flex; align-items: center; justify-content: space-between;
    padding-top: var(--sp-3); min-height: 44px;
}
.t-title { font-size: var(--text-base); font-weight: 700; letter-spacing: .5px; }
.icircle.back { color: var(--ink); }
.coin-balance {
    display: inline-flex; align-items: baseline; gap: var(--sp-1);
    font-size: var(--text-sm); font-weight: 800; color: var(--brand-dark);
}
.coin-balance i { font-style: normal; font-size: var(--text-xs); font-weight: 600; color: var(--ink-2); }

/* 签到主卡：暖琥珀渐变 + 顶角柔光（页面主视觉，仅此处使用装饰） */
.sign-card {
    position: relative; overflow: hidden;
    margin-top: var(--sp-4); padding: var(--sp-5) var(--sp-5) var(--sp-5);
    border-radius: var(--radius);
    background: linear-gradient(160deg, #F8B739 0%, #EE9A2F 52%, #E07B22 100%);
    color: var(--paper);
    box-shadow: 0 12px 28px rgba(214, 138, 36, .28);
}
.sc-glow {
    position: absolute; top: -70px; right: -50px; width: 180px; height: 180px;
    border-radius: var(--radius-circle); background: rgba(255, 255, 255, .22);
    pointer-events: none;
}
.sc-head { position: relative; z-index: 1; }
.sc-head b { display: block; font-size: var(--text-lg); font-weight: 800; letter-spacing: .5px; }
.sc-head span { display: block; margin-top: var(--sp-2); font-size: var(--text-xs); color: rgba(255, 253, 245, .82); }
.sc-amount {
    position: relative; z-index: 1;
    display: flex; align-items: baseline; justify-content: center; gap: var(--sp-2);
    margin: var(--sp-5) 0 var(--sp-4);
}
.sc-amount .coin {
    width: 26px; height: 26px; border-radius: var(--radius-circle);
    background: #FFE39A; color: #B96A10;
    font-size: var(--text-base); font-weight: 800; line-height: var(--leading-base); text-align: center;
    box-shadow: inset 0 -2px 0 rgba(185, 106, 16, .22);
}
.sc-amount b { font-size: var(--text-3xl); line-height: 1; font-weight: 800; letter-spacing: 1px; }
.sc-amount i { font-style: normal; font-size: var(--text-sm); font-weight: 700; }

/* 7 天进度格 */
.cycle { position: relative; z-index: 1; display: grid; grid-template-columns: repeat(7, 1fr); gap: var(--sp-2); }
.cycle .day {
    display: flex; flex-direction: column; align-items: center; gap: var(--sp-2);
    padding: var(--sp-2) 0 var(--sp-2); border-radius: var(--radius-8);
    background: rgba(255, 253, 245, .18);
    border: 1px solid rgba(255, 253, 245, .25);
}
.cycle .day .d { font-size: var(--text-xs); color: rgba(255, 253, 245, .82); white-space: nowrap; }
.cycle .day .r { display: flex; align-items: center; justify-content: center; height: 18px; font-size: var(--text-xs); font-weight: 800; }
.cycle .day.signed { background: rgba(255, 253, 245, .32); }
.cycle .day.today {
    background: var(--paper); color: #C4711A; border-color: var(--paper);
    box-shadow: 0 4px 12px rgba(140, 78, 12, .22);
}
.cycle .day.today .d { color: #C4711A; }

/* 签到按钮 */
.sign-btn {
    position: relative; z-index: 1;
    width: 100%; height: var(--control-height-lg); margin-top: var(--sp-4);
    border: 0; border-radius: var(--radius);
    background: var(--paper); color: #C4711A;
    font-size: var(--text-base); font-weight: 800; letter-spacing: .5px;
    cursor: pointer; transition: transform var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.sign-btn:hover:not(:disabled) { transform: translateY(-1px); }
.sign-btn:disabled { opacity: .72; cursor: default; }
.sc-foot { position: relative; z-index: 1; margin-top: var(--sp-3); text-align: center; font-size: var(--text-xs); color: rgba(255, 253, 245, .86); }
.sc-foot b { font-weight: 800; }

/* 联动卡 */
.link-card { margin-top: var(--sp-4); padding: var(--sp-1) var(--sp-4) var(--sp-4); }
.lc-title { padding: var(--sp-3) 0 var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); letter-spacing: 1px; }
.lc-row { display: flex; align-items: center; justify-content: space-between; padding: var(--sp-3) 0; }
.lc-row + .lc-row { border-top: 1px solid var(--line); }
.lc-name { font-size: var(--text-xs); font-weight: 600; color: var(--ink); }
.lc-val { font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); }
.pet-btn {
    width: 100%; height: var(--control-height-md); margin-top: var(--sp-1);
    border: 1px solid var(--line); border-radius: var(--radius-sm);
    background: var(--page); color: var(--ink-2);
    font-size: var(--text-xs); font-weight: 700; cursor: pointer;
}
.pet-btn:hover { background: var(--brand-light); color: var(--brand-dark); }

.tip { margin: var(--sp-4) var(--sp-1) 0; font-size: var(--text-xs); line-height: var(--leading-xs); color: var(--ink-2); text-align: center; }

/* 桌面限宽居中 */
@media (min-width: 769px) {
    .signin-page { max-width: 640px; }
    .sc-amount b { font-size: var(--text-display-1); }
}
</style>
