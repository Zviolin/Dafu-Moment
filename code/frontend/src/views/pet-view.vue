<template>
    <div class="page-wrap pet">
        <!-- 顶部返回头 -->
        <div class="topbar">
            <span class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="t-title">我的宠物</b>
            <!-- 金币余额：常驻右上角，返回本页实时刷新 -->
            <span class="coin-pill" title="我的金币">
                <img src="/assets/icons/grid-coin.png" alt="" />
                <b class="score-num">{{ coins }}</b>
            </span>
        </div>

        <div class="pet-main">
            <div class="pet-hero">
        <!-- 1. 宠物舞台：表情随真实饱腹状态切换 + 装扮叠加；宠物是整页第一视觉 -->
        <div class="petstage fade-up">
            <span class="tray"></span>
            <span class="stage-pet">
                <!-- 舞台形象：无装扮走表情状态机；穿装扮时右上角挂状态角标（圆内为当前状态整只小包子） -->
                <img v-if="!pet.dress_id" class="pet" :class="{ bump: feed_bump }" :src="stage_face" alt="福宝" />
                <img v-else class="pet dress" :class="{ bump: feed_bump }" :src="`/assets/pet-dress/${pet.dress_id}.png${PET_DRESS_VER}`" alt="装扮" decoding="async" />
                <span v-if="pet.dress_id" class="mood-badge" :title="mood_label">
                    <img :src="badge_face" alt="" decoding="async" />
                </span>
            </span>
            <span v-if="float_on" class="float-plus">经验 +10</span>
        </div>

        <!-- 2. 名称 + 主人/点亮信息 + 成长值 -->
        <div class="pet-name">
            {{ pet.name || '小福宝' }}
            <button class="rename-btn" type="button" title="给福宝改名字" aria-label="给福宝改名字" @click="rename_pet">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
            </button>
        </div>
        <div class="owner-line">
            <img class="avatar-fix" :src="avatar_src" alt="" />
            <span class="owner-nick">{{ nick }}</span>
            <span class="owner-dot">·</span>
            <span>已点亮 <b>{{ pet.lit_days }}</b> 天</span>
        </div>
        <div class="lvrow">
            <span class="lvb">Lv.{{ pet.level }}</span>
            <span class="bar"><i :style="{ width: growth_pct + '%' }"></i></span>
        </div>
            </div>

            <div class="pet-actions">
        <!-- 3. 照顾区：饱腹度 + 投喂 / 换装（主操作集中，不再散落） -->
        <section class="care-card fade-up">
            <div class="sat-row">
                <span class="sat-label">饱腹度</span>
                <span class="sat-bar"><i :style="{ width: satiety + '%' }"></i></span>
                <b class="sat-num">{{ satiety }}</b>
            </div>
            <p v-if="pet.mood === 'hungry'" class="hungry-line">
                <span>{{ pet.fed_never ? '福宝还没开饭…' : '福宝饿肚子了…' }}</span>
                <router-link to="/checkin">去打卡领道具 ›</router-link>
            </p>
            <div class="care-actions">
                <button class="btn-primary feed-btn" :class="{ bumping: feed_bump }" @click="feed" :disabled="feeding">
                    {{ feeding ? '投喂中…' : (pet.props > 0 ? `投喂 · 道具 ×${pet.props}` : '投喂') }}
                </button>
                <button type="button" class="dress-btn" @click="skin_open = true">
                    <img src="/assets/icons/grid-avatar.png" alt="" />
                    换装
                </button>
            </div>
            <div v-if="feed_lack" class="feed-lack">金币不足</div>
        </section>

        <!-- 4. 快捷入口：赚金币 / 福宝广场 / 陪聊 -->
        <nav class="quick-grid fade-up" aria-label="宠物快捷入口">
            <router-link class="quick-btn" to="/tasks">
                <img src="/assets/icons/grid-coin.png" alt="" />
                <span>赚金币</span>
            </router-link>
            <router-link class="quick-btn" to="/pet-community">
                <img src="/assets/icons/grid-home.png" alt="" />
                <span>福宝广场</span>
            </router-link>
            <router-link class="quick-btn" to="/ai">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-8 8H6l-3 2 1-4a8 8 0 0 1-1-4 8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></svg>
                <span>陪福宝聊</span>
            </router-link>
        </nav>
            </div>
        </div>

        <!-- 6. 形象弹层 -->
        <div v-if="skin_open" class="skin-mask" @click.self="skin_open = false">
            <div class="skin-panel">
                <div class="sp-head">
                    <b>福宝的形象</b>
                    <span class="sp-close" aria-label="关闭" @click="skin_open = false">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </span>
                </div>
                <div class="sp-sec">装扮橱窗</div>
                <div class="face-grid">
                    <!-- 初始形象：脱下装扮回到基础包子（免费、无等级限制） -->
                    <div class="sg" :class="{ on: !pet.dress_id }" @click="unwear">
                        <span v-if="!pet.dress_id" class="using">使用中</span>
                        <span class="sg-img"><img src="/assets/pet/base.png" alt="初始形象" width="72" height="72" loading="lazy" decoding="async" /></span>
                        <div class="nm">初始形象</div>
                        <div class="tg">默认</div>
                    </div>
                    <div
                        v-for="d in pet.dresses" :key="d.id"
                        class="sg" :class="{ on: pet.dress_id === d.id, locked: d.locked }"
                        @click="wear(d)"
                    >
                        <span v-if="pet.dress_id === d.id" class="using">使用中</span>
                        <span class="sg-img">
                            <img :src="`/assets/pet-dress/${d.id}.png${PET_DRESS_VER}`" :alt="d.name" width="72" height="72" loading="lazy" decoding="async" />
                            <span v-if="d.locked" class="lock-ic">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                            </span>
                        </span>
                        <div class="nm">{{ d.name }}</div>
                        <div class="tg">{{ dress_tag(d) }}</div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
/**
 * 宠物成长页（r78 修正）：
 * - 全部状态来自 /me/pet：点亮天数按 pet.created_at 真实计算，不再写死 128 天
 * - 喂食调用 /me/pet/feed：道具优先，无道具扣 10 金币；金币不足给出明确引导
 * - 装扮调用 /me/pet/dress：未拥有先扣金币，已拥有才可直接切换
 * - 表情按后端 mood 切换；图片已统一抠成透明底
 */
import { ref, reactive, computed, onMounted, onActivated, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_pet, api_auth } from '../api';
import { load_json } from '../utils/storage.js';
// 初始形象偏好（纯前端：后端暂不支持脱下装扮）
import { is_initial_look, mask_dress, notify_pet_look, set_initial_look } from '../utils/pet-look.js';
// 福宝形象状态机（与 AI 页共用）
import { pet_satiety, pet_state_key, pet_face_src, pet_badge_src, PET_MOOD_LABELS } from '../utils/pet-face.js';
// 装扮解锁等级表（纯前端规则：等级不足不可购买，已拥有不受影响）
import { apply_unlock_rules } from '../utils/pet-dress-unlock.js';
// 贴纸缓存版本号（r81）：图片体积优化后换缓存键，避免命中年缓存旧大图
import { PET_DRESS_VER } from '../utils/asset-version.js';
import { avatar_url } from '../utils/format';
import { use_escape_close } from '../utils/escape';
import { useCoinStore } from '../stores/coin';

const router = useRouter();

const nick = ref('知食小王');
const avatar_src = ref('/assets/avatar-user.png');
const feeding = ref(false);
const feed_bump = ref(false);
const float_on = ref(false);
const skin_open = ref(false);
use_escape_close(() => skin_open.value, () => { skin_open.value = false; });
const coin = useCoinStore();
const pet = reactive({
    name: '小福宝', level: 1, exp: 0, exp_next: 50, exp_level_base: 0,
    props: 0, coins: 0, lit_days: 1, feed_total: 0, mood: 'normal',
    feed_price: 10,
    fed_never: true,
    dress_id: null, dresses: [],
});

/** 本次投喂金币价（后端 state 里给 feed_price，未返回时按 10 兜底） */
const feed_price = computed(() => Number(pet.feed_price) || 10);

/** 金币余额：读全局 store（喂食后立即更新，任务中心同源） */
const coins = computed(() => coin.balance);

/** 金币不足：没有道具且余额不够一次投喂（用于按钮下方「没有金币」提示） */
const feed_lack = computed(() => Number(pet.props) <= 0 && coins.value < feed_price.value);

// 舞台表情已由 stage_face 状态机接管（见 satiety 下方），此处不再单独定义 pet_face

// 饱腹度按「距上次投喂时长」连续衰减：0h=100 → 12h=60 → 24h=25 → 48h=0，投喂动画期间满值
// （r92：不再用 mood 映射跳变值，避免投喂后 95→90 突降；now 每 30s 走针驱动重算）
const now = ref(Date.now());
let satiety_ticker = 0;
onMounted(() => { satiety_ticker = window.setInterval(() => { now.value = Date.now(); }, 30000); });
onUnmounted(() => window.clearInterval(satiety_ticker));
const satiety = computed(() => pet_satiety(pet, now.value, feed_bump.value));

/**
 * 当前状态键：舞台表情与装扮角标共用同一套判定
 * 判定规则见 utils/pet-face.js（与 AI 页共用，避免两处表情不一致）
 */
const state_key = computed(() => pet_state_key(pet, now.value, feed_bump.value));

const stage_face = computed(() => pet_face_src(pet, now.value, feed_bump.value));

/** 穿装扮时的右上角状态角标（圆形素材里是当前状态的整只小包子） */
const badge_face = computed(() => pet_badge_src(pet, now.value, feed_bump.value));

const mood_label = computed(() => PET_MOOD_LABELS[state_key.value] || '');

// 当前等级内成长进度
const growth_pct = computed(() => {
    if (!pet.exp_next) return 100;
    const span = pet.exp_next - pet.exp_level_base;
    return span > 0 ? Math.min(100, Math.round(((pet.exp - pet.exp_level_base) / span) * 100)) : 100;
});

/**
 * 装扮角标：锁定 / 已拥有 / 价格
 * @param {Object} d
 * @returns {string}
 */
function dress_tag(d) {
    if (d.locked) return `Lv.${d.min_level} 解锁`;
    if (d.owned) return d.active ? '使用中' : '已拥有';
    return d.price ? `${d.price} 金币` : '免费解锁';
}

/**
 * 统一写入宠物状态（加载 / 投喂 / 换装三处共用）：
 * - 装扮套用前端解锁规则：等级不足锁定，已拥有的不因掉级失效
 * - 选择了「初始形象」时屏蔽后端返回的装扮（后端仍保存着上次穿的装扮）
 * @param {Object} data /me/pet 返回的 data
 */
function apply_state(data) {
    Object.assign(pet, data);
    pet.dresses = apply_unlock_rules(data.dresses, data.level);
    pet.dress_id = mask_dress(data.dress_id);
    // 宠物接口同时带回金币余额，同步到全局 store（任务中心/签到页共用同一份）
    coin.sync(data?.coins);
}

/**
 * 给福宝改名字（后端 PUT /me/pet/name，1-16 字符）
 */
async function rename_pet() {
    let value;
    try {
        ({ value } = await ElMessageBox.prompt('给福宝取个新名字（1-16 个字）', '改名字', {
            inputValue: pet.name || '小福宝',
            inputPattern: /^[\s\S]{1,16}$/,
            inputErrorMessage: '名字需 1-16 个字符',
            confirmButtonText: '保存',
            cancelButtonText: '取消',
        }));
    } catch (e) {
        return; // 取消或关闭弹窗
    }
    const name = String(value || '').trim();
    if (!name || name === pet.name) return;
    try {
        apply_state(await api_pet.rename(name));
        ElMessage.success(`以后就叫它「${name}」啦`);
    } catch (e) {
        if (!e?.toast_shown) ElMessage.error(e?.message || '改名失败，请稍后再试');
    }
}

/**
 * 拉取真实宠物状态
 */
async function load() {
    const data = await api_pet.state();
    apply_state(data);
}

/**
 * 加载用户昵称/头像
 */
async function load_user() {
    try {
        const me = await api_auth.me();
        if (me?.nickname) nick.value = me.nickname;
        if (me?.avatar_object_key) avatar_src.value = avatar_url(me.avatar_object_key);
    } catch {
        const u = load_json('fk_user', null);
        if (u?.nickname) nick.value = u.nickname;
    }
}

/**
 * 返回上一页
 */
function go_back() {
    router.back();
}

/**
 * 「暂时无法投喂」弹窗：确认去任务中心，取消（去签到）才跳签到页。
 * 注意：点右上角 × 或遮罩关闭时 reject 的 action 是 'close'，不能按取消处理，
 * 否则关弹窗会被误当作「去签到」直接跳页。
 */
function ask_for_props(msg) {
    ElMessageBox.confirm(msg, '暂时无法投喂', {
        confirmButtonText: '去任务中心', cancelButtonText: '去签到', type: 'warning',
        customClass: 'feed-lack-dialog',
        // 默认 distinguishCancelAndClose 为 false：点 × / 遮罩 / ESC 也会以 'cancel' reject，
        // 必须开启区分，关闭弹窗才会返回 'close'，不会误跳签到页
        distinguishCancelAndClose: true,
    }).then(() => router.push('/tasks')).catch((action) => {
        if (action === 'cancel') router.push('/checkin');
    });
}

/**
 * 投喂（后端结算，失败提示原因）
 */
async function feed() {
    if (feeding.value) return;
    // 金币不足且无道具：直接明确提示「没有金币」，不发请求（r90）
    if (feed_lack.value) {
        ask_for_props('金币不足，签到可领 1 个道具');
        return;
    }
    feeding.value = true;
    try {
        const data = await api_pet.feed();
        apply_state(data);
        const how = data.fed_cost_type === 'coin' ? `消耗 ${data.fed_cost_amount} 金币` : '消耗 1 个道具';
        ElMessage.success(`投喂成功，${how}，经验 +10`);
        feed_bump.value = true;
        float_on.value = true;
        setTimeout(() => { feed_bump.value = false; }, 1400);
        setTimeout(() => { float_on.value = false; }, 1000);
    } catch (e) {
        ask_for_props(e?.message || '投喂失败');
    } finally {
        feeding.value = false;
    }
}

/**
 * 换回初始形象（脱下当前装扮）
 * 后端接口只接受存在的装扮 id，这里改为前端偏好：本地屏蔽装扮，不调接口、不扣金币
 */
async function unwear() {
    if (!pet.dress_id && is_initial_look()) return ElMessage.info('福宝现在就是初始形象');
    set_initial_look(true);
    pet.dress_id = null;
    notify_pet_look();
    ElMessage.success('已换回初始形象');
}

/**
 * 穿戴/购买装扮
 * @param {Object} d
 */
async function wear(d) {
    if (d.active) return ElMessage.info('福宝正穿着这件装扮');
    if (d.locked) return ElMessage.warning(`需要 Lv.${d.min_level} 才能解锁「${d.name}」`);
    try {
        if (!d.owned && d.price > 0) {
            await ElMessageBox.confirm(`「${d.name}」尚未拥有，要花费 ${d.price} 金币购买并穿上吗？`, '购买装扮', {
                confirmButtonText: '购买并穿戴', cancelButtonText: '再想想', type: 'warning',
            });
        }
        const data = await api_pet.wear(d.id);
        set_initial_look(false); // 换上装扮后清除「初始形象」偏好
        apply_state(data);
        notify_pet_look();
        ElMessage.success(data.dress_bought ? `已购买「${d.name}」并穿戴` : `已换上「${d.name}」`);
    } catch (e) {
        if (e === 'cancel' || e === 'close') return;
        if (!e?.toast_shown) ElMessage.warning(e?.message || '装扮操作失败');
    }
}

onMounted(async () => {
    await load_user();
    try { await load(); } catch (e) { if (!e?.toast_shown) ElMessage.error(e?.message || '宠物状态加载失败'); }
});

// 页面被 keep-alive 缓存：从其他界面返回时重新拉取，金币/等级/饱腹度实时更新
let activated_once = false;
onActivated(async () => {
    if (!activated_once) { activated_once = true; return; }  // 首次进入由 onMounted 负责
    try { await load(); } catch { /* 返回刷新失败时不打断浏览 */ }
});
</script>

<style scoped>
/* 纵向分配：宠物舞台吃掉多余高度并居中，照顾卡/快捷入口贴底，避免底部大片留白 */
.page-wrap.pet { display: flex; flex-direction: column; flex: 1; padding-bottom: var(--sp-6); }
.pet-main { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.pet-hero { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; }
.pet-actions { flex-shrink: 0; }
/* 移动端底部被固定 tabbar 占用：页脚已隐藏，这里留出 tabbar 高度，操作区贴在 tabbar 上方 */
@media (max-width: 768px) {
    .page-wrap.pet { padding-bottom: var(--space-88); }
}

/* 投喂不足弹窗：加大高度，按钮等宽对齐 */
:global(.feed-lack-dialog) {
    min-height: 220px;
    padding: var(--sp-6) var(--sp-5) var(--sp-5);
    border-radius: var(--radius-16);
}
:global(.feed-lack-dialog .el-message-box__header) { padding-bottom: var(--sp-3); }
:global(.feed-lack-dialog .el-message-box__content) { padding: var(--sp-4) 0 var(--sp-6); }
:global(.feed-lack-dialog .el-message-box__btns) { display: flex; gap: var(--sp-3); }
:global(.feed-lack-dialog .el-message-box__btns .el-button) {
    flex: 1;
    margin: 0;
    height: var(--control-height-touch);
    font-size: var(--text-sm);
}
/* 顶部返回头 */
.topbar { display: flex; align-items: center; justify-content: space-between; padding-top: var(--sp-3); min-height: 44px; }
.t-title { font-size: var(--text-base); font-weight: 700; letter-spacing: 0.5px; }
/* 金币余额：右上角金色胶囊，比原提示行更醒目 */
.coin-pill {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    height: var(--control-height-sm); padding: 0 var(--sp-3) 0 var(--sp-2);
    border-radius: var(--radius-pill);
    background: linear-gradient(135deg, #FFE7AE, #F3C24F);
    border: 1.5px solid #C6973A;
    box-shadow: 0 2px 0 rgba(61, 47, 30, 0.18);
    flex-shrink: 0;
}
.coin-pill img { width: var(--icon-md); height: var(--icon-md); object-fit: contain; }
.coin-pill b { font-size: var(--text-base); font-weight: 800; color: #6B4A12; line-height: 1; }
.icircle.back { color: var(--ink); }

/* 主人 / 点亮信息：从顶部独立行下移，弱化为宠物名下方的一行小字 */
.owner-line {
    display: flex; align-items: center; justify-content: center; gap: var(--sp-1);
    margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2);
}
.owner-line .avatar-fix { width: 20px; height: 20px; border-radius: var(--radius-circle); }
.owner-nick { max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.owner-dot { color: var(--ink-3); }
.owner-line b { color: var(--brand); }

/* 宠物舞台：宠物是整页第一视觉，背后加一层暖色光晕 */
.petstage { position: relative; height: 248px; display: flex; align-items: flex-end; justify-content: center; }
.petstage::before {
    content: ''; position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%);
    width: 260px; height: 260px; border-radius: var(--radius-circle); z-index: 0; pointer-events: none;
    background: radial-gradient(circle, rgba(255, 233, 184, .72) 0%, rgba(255, 253, 245, 0) 68%);
}
.tray {
    position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%); z-index: 1;
    width: 220px; height: 26px; border-radius: var(--radius-circle);
    background: radial-gradient(ellipse at center, #D9C69A 0%, rgba(217, 198, 154, 0) 72%);
}
/* 注意：根元素类名含 pet（page-wrap pet），图片规则必须限定在 .petstage 内，
   否则 .pet 会命中根容器导致整页被压成 168px（历史事故） */
/* 舞台容器：角色图与角标的共同定位基准（随媒体查询 184 → 230） */
.stage-pet { position: relative; width: 184px; height: 184px; z-index: 2; }
.petstage .pet { width: 100%; height: 100%; object-fit: contain; display: block; transition: opacity var(--dur-page) var(--ease-out); }
/* 装扮叠加层：在 .stage-pet 内与宠物图同位覆盖 */
.petstage .pet.dress { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
/* 状态角标：穿装扮时挂在右上角，圆内是当前状态的整只小包子（素材 assets/pet/badge/） */
.mood-badge {
    position: absolute; top: 2px; right: -2px; z-index: 4;
    width: 38px; height: 38px; border-radius: var(--radius-circle);
    background: #fff; border: 2px solid #F0E4D2;
    box-shadow: 0 0 0 2px rgba(255, 253, 248, .92);
    overflow: hidden;
}
.mood-badge img { width: 100%; height: 100%; object-fit: contain; display: block; }
.petstage .pet.bump { animation: bump .5s ease; }
@keyframes bump {
    0%, 100% { transform: translateY(0); }
    35% { transform: translateY(-10px) scale(1.04); }
    70% { transform: translateY(0); }
}
.float-plus {
    position: absolute; top: 34px; left: 50%; transform: translateX(-50%); z-index: 4;
    font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark);
    background: var(--brand-light); border-radius: var(--radius-sm); padding: var(--sp-1) var(--sp-3);
    animation: float_up 1s ease both;
}
@keyframes float_up {
    from { opacity: 0; transform: translate(-50%, 6px); }
    30% { opacity: 1; }
    to { opacity: 0; transform: translate(-50%, -22px); }
}

/* 名称 + 等级行 */
.pet-name { text-align: center; font-size: var(--text-lg); font-weight: 700; display: flex; align-items: center; justify-content: center; gap: var(--sp-1); }
/* 名字旁的小铅笔：点击改名（后端已有 PUT /me/pet/name） */
.rename-btn {
    width: 20px; height: var(--control-height-xs); padding: 0; border: none; border-radius: var(--radius-circle);
    background: transparent; color: var(--ink-2); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.rename-btn:hover { background: rgba(201, 138, 30, .12); color: var(--brand); }
.lvrow { display: flex; align-items: center; justify-content: center; gap: var(--sp-3); margin-top: var(--sp-3); }
.lvb { width: 32px; height: 32px; border-radius: var(--radius-circle); background: var(--brand); color: var(--paper); font-size: var(--text-xs); font-weight: 800; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.bar { width: 150px; height: 12px; border-radius: var(--radius-8); background: #EDE0C2; overflow: hidden; }
.bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--sun), var(--star)); border-radius: var(--radius-8); transition: width var(--dur-slow) var(--ease-out); }
/* 照顾区：饱腹度 + 投喂/换装集中在一张卡里，形成明确主操作 */
.care-card {
    margin-top: var(--sp-5);
    padding: var(--sp-4);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-16);
    box-shadow: var(--shadow-soft);
}
.sat-row { display: flex; align-items: center; gap: var(--sp-3); }
.sat-label { font-size: var(--text-xs); color: var(--ink-2); flex-shrink: 0; }
.sat-bar { flex: 1; height: 10px; border-radius: var(--radius-8); background: #EDE0C2; overflow: hidden; }
.sat-bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--sun), var(--star)); border-radius: var(--radius-8); transition: width var(--dur-slow) var(--ease-out); }
.sat-num { font-size: var(--text-sm); min-width: 26px; text-align: right; }
.hungry-line {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
    margin-top: var(--sp-3); font-size: var(--text-xs); color: var(--ink-2);
}
.hungry-line a { color: var(--brand-dark); font-weight: 700; text-decoration: none; flex-shrink: 0; }
.hungry-line a:hover { color: var(--brand); }
.care-actions { display: flex; gap: var(--sp-3); margin-top: var(--sp-4); }
.feed-btn { flex: 1; display: flex; width: auto; height: var(--control-height-touch); margin: 0; font-size: var(--text-sm); font-weight: 800; }
.feed-btn.bumping { animation: bump .5s ease; }
.dress-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2);
    width: 112px; height: var(--control-height-touch); flex-shrink: 0;
    padding: 0 var(--sp-3); border: 1px solid var(--line); border-radius: var(--radius-12);
    background: var(--paper); color: var(--ink); font-size: var(--text-sm); font-weight: 700;
    font-family: inherit; cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.dress-btn img { width: var(--icon-md); height: var(--icon-md); object-fit: contain; }
.dress-btn:hover { background: var(--brand-light); border-color: var(--brand); }
/* 金币不足提示：淡红底小条，在操作行下方（r90） */
.feed-lack {
    width: fit-content; margin: var(--sp-2) auto 0; padding: var(--sp-1) var(--sp-3);
    border-radius: var(--radius-pill); background: #FBEAE5; color: #C0533E;
    font-size: var(--text-xs); font-weight: 700; line-height: var(--leading-xs);
}

/* 快捷入口：3 个等宽按钮，替代原先三张大图卡 */
.quick-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-3); margin-top: var(--sp-3); }
.quick-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2);
    height: var(--control-height-touch); min-width: 0;
    border: 1px solid var(--line); border-radius: var(--radius-12);
    background: var(--paper); color: var(--ink);
    font-size: var(--text-xs); font-weight: 700; text-decoration: none;
    transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.quick-btn img { width: var(--icon-md); height: var(--icon-md); object-fit: contain; flex-shrink: 0; }
.quick-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quick-btn:hover { background: var(--brand-light); border-color: var(--brand); color: var(--brand-dark); }
.sg { position: relative; flex: 0 0 76px; text-align: center; }
/* 方形图外框：圆润描边容器 + overflow hidden，贴纸 contain 完整显示 */
.sg-img {
    position: relative;
    display: block; width: 64px; height: 64px; margin: 0 auto;
    border-radius: var(--radius-16); border: 1.5px solid var(--line); background: var(--paper);
    overflow: hidden; transition: border-color var(--dur-fast) var(--ease-out);
}
.sg-img img {
    /* 完整贴纸 contain 显示，不放大裁切（与原型一致的查看比例） */
    width: 100%; height: 100%; object-fit: contain;
}
/* 未解锁：图片去色压暗 + 右上角小锁，等级不足不可购买 */
.sg.locked .sg-img img { filter: grayscale(.92); opacity: .5; }
.sg.locked .sg-img { border-style: dashed; border-color: #E2D5BF; }
.sg.locked .nm { color: var(--ink-2); }
.sg.locked .tg { color: var(--brand-dark); }
.lock-ic {
    position: absolute; top: 2px; right: 2px; width: 15px; height: 15px; border-radius: var(--radius-circle);
    background: rgba(255, 255, 255, .94); color: var(--brand-dark);
    display: flex; align-items: center; justify-content: center;
}
.sg.on .sg-img { border-color: var(--brand); background: var(--brand-light); }
.sg .using {
    position: absolute; top: -5px; left: 2px; font-size: var(--text-xs);
    background: var(--brand); color: #FFF; padding: 1px var(--sp-2); border-radius: var(--radius-6); z-index: 1;
}
.sg .nm { font-size: var(--text-xs); font-weight: 600; margin-top: var(--sp-1); }
.sg .tg { font-size: var(--text-xs); color: var(--ink-2); }

/* 形象弹层：遮罩 + 底部弹出卡（层级高于 tabbar，装扮/表情网格平铺，整层竖直滚动） */
.skin-mask {
    position: fixed; inset: 0; z-index: 300; /* 高于 tabbar(200)，底部内容不被导航遮挡 */
    background: rgba(58, 46, 26, .4);
    display: flex; align-items: flex-end; justify-content: center;
    animation: fade-in var(--dur-base) var(--ease-out);
}
.skin-panel {
    width: 100%; max-height: 82vh; overflow-y: auto;
    background: var(--page); border-radius: var(--radius-24) var(--radius-24) 0 0;
    padding: var(--sp-4) var(--sp-4) var(--sp-6); animation: mac-pop var(--dur-base) var(--ease-soft);
    /* 整层竖直滚动，滚动轴全部隐藏 */
    scrollbar-width: none;
    -ms-overflow-style: none;
}
.skin-panel::-webkit-scrollbar { display: none; }
.sp-head { display: flex; align-items: center; margin-bottom: var(--sp-1); }
.sp-head b { font-size: var(--text-base); }
.sp-close {
    margin-left: auto; width: 30px; height: 30px; border-radius: var(--radius-circle);
    background: var(--paper); box-shadow: var(--shadow-soft);
    display: flex; align-items: center; justify-content: center;
    color: var(--ink-2); cursor: pointer;
}
.sp-sec { font-size: var(--text-sm); font-weight: 800; margin: var(--sp-4) 0 var(--sp-3); }
/* 装扮 + 表情统一网格平铺（4 列） */
.face-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--sp-3) var(--sp-2); }
.face-grid .sg { flex: none; }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 整页限宽 860 居中（限定根组合类，避免命中 .petstage 内的 .pet 图片） */
    .page-wrap.pet { max-width: 860px; }
    /* 宠物舞台居中放大：宠物图 184 → 230，舞台高度随行 */
    .petstage { height: 300px; }
    .petstage::before { width: 320px; height: 320px; }
    .stage-pet { width: 230px; height: 230px; }
    /* 角标随舞台等比放大 38 → 46 */
    .mood-badge { width: 46px; height: 46px; top: 4px; right: 0; }
    .care-card { padding: var(--sp-5); }
    /* 形象弹层：桌面限宽居中，格子加大 */
    .skin-panel { max-width: 560px; margin: 0 auto; }
    .sg-img { width: 72px; height: 72px; }
}

/* ===== 桌面适配（≥1200）===== */

/* 矮屏手机/窄窗口：压缩舞台，保证照顾卡与快捷入口完整落在 tabbar 上方
   放在文件末尾覆盖前面的基础尺寸（媒体查询本身不提升优先级） */
@media (max-width: 768px) and (max-height: 720px) {
    .page-wrap.pet { padding-bottom: var(--space-80); }
    .petstage { height: 176px; }
    .stage-pet { width: 168px; height: 168px; }
    .petstage::before { width: 210px; height: 210px; }
    .tray { width: 200px; }
    .mood-badge { width: 36px; height: 36px; }
}
</style>
