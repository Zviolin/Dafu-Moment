<template>
    <div class="page-wrap pet-community">
        <!-- 顶部返回头：全服数量为 pet 表真实计数 -->
        <div class="topbar">
            <span class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="t-title">福宝广场</b>
            <span class="t-right">全服 {{ total }} 只福宝</span>
        </div>

        <!-- 我的宠物入口卡：真实等级/道具/金币；整卡为链接，键盘可访问 -->
        <router-link class="card mine-entry fade-up" to="/pet">
            <span class="mine-stage">
                <img v-if="!mine.dress_id" class="mine-pet base" :src="face_of(mine.mood)" alt="我家的福宝" />
                <img v-if="mine.dress_id" class="mine-dress" :src="dress_src(mine.dress_id)" alt="" decoding="async" />
                <span v-if="mine.dress_id" class="p-badge"><img :src="badge_of(mine.mood)" alt="" /></span>
            </span>
            <div class="mine-info">
                <b>{{ mine.pet_name || '小福宝' }}</b>
                <span class="mine-sat">
                    <i class="sat-bar"><em :style="{ width: mine_satiety + '%' }"></em></i>
                    已点亮 {{ mine.lit_days }} 天
                </span>
                <span class="mine-sub">Lv.{{ mine.level }} · 道具 ×{{ mine.props ?? 0 }} · {{ mine.coins ?? 0 }} 金币</span>
                <span class="mine-rank">{{ mine_rank_text }}</span>
            </div>
            <span class="mine-cta">小窝 ›</span>
        </router-link>

        <!-- 真实投喂榜 Top3：只收喂过至少 1 次的福宝（0 次不上榜） -->
        <div class="sec"><b>累计投喂榜</b><span>按真实喂食次数排序 · 点卡片看宠物档案</span></div>
        <section v-if="ranking.length" class="top3 fade-up">
            <button v-for="t in ranking" :key="t.user_id" type="button" class="t-card" @click="open_pet(t)">
                <span class="rank" :class="`r${t.rank}`">{{ t.rank }}</span>
                <span class="t-pet">
                    <img v-if="!look_dress(t)" :src="face_of(t.mood)" alt="" loading="lazy" />
                    <img v-else :src="dress_src(look_dress(t))" alt="" loading="lazy" />
                    <span v-if="look_dress(t)" class="t-badge"><img :src="badge_of(t.mood)" alt="" loading="lazy" /></span>
                </span>
                <b class="t-name">{{ t.pet_name || '小福宝' }}</b>
                <span class="t-owner">{{ t.nickname }}</span>
                <span class="t-count">喂了 {{ t.feed_total }} 次</span>
            </button>
        </section>
        <!-- 空态：全服还没有任何投喂记录时，不拿 0 次的福宝凑榜 -->
        <p v-else-if="loaded" class="rank-empty">还没有同学投喂过福宝，去「我的宠物」喂第一口吧～</p>

        <!-- 宠物广场：真实宠物卡流（双列网格，整卡可点开档案） -->
        <div class="sec"><b>全服福宝</b><span>每只福宝都来自真实账号</span></div>
        <section class="p-list">
            <button
                v-for="(p, i) in pets" :key="p.user_id" type="button"
                class="card p-card fade-up" :style="{ animationDelay: `${(i % 6) * 40}ms` }"
                :aria-label="`查看 ${p.pet_name || '小福宝'} 的宠物档案`" @click="open_pet(p)"
            >
                <span class="p-pet-wrap">
                    <img v-if="!look_dress(p)" class="p-pet base" :src="face_of(p.mood)" alt="" loading="lazy" decoding="async" />
                    <img v-else class="p-dress" :src="dress_src(look_dress(p))" alt="" loading="lazy" decoding="async" />
                    <span v-if="look_dress(p)" class="p-badge"><img :src="badge_of(p.mood)" alt="" loading="lazy" /></span>
                </span>
                <span class="p-body">
                    <span class="p-title">
                        <b class="p-name">{{ p.pet_name || '小福宝' }}</b>
                        <em class="p-lv">Lv.{{ p.level }}</em>
                    </span>
                    <span class="p-owner">
                        <img class="avatar-fix" :src="avatar_of(p)" alt="" />
                        <span class="ow-name">{{ p.nickname }}</span>
                        <span class="chip" v-if="p.is_me">我</span>
                    </span>
                    <span class="p-stats">
                        <span v-if="p.feed_total > 0">投喂 <b>{{ p.feed_total }}</b> 次</span>
                        <span v-else>未投喂</span>
                        <span>点亮 <b>{{ p.lit_days }}</b> 天</span>
                    </span>
                    <span class="p-more">查看档案 ›</span>
                </span>
            </button>
        </section>
        <p v-if="loaded && pets.length === 0" class="list-empty">还没有同学养福宝，快去签到领养第一只吧～</p>

        <!-- 宠物档案：点击广场/榜单任意福宝打开；移动端底部抽屉，桌面居中 -->
        <Teleport to="body">
            <Transition name="pd-fade">
                <div v-if="selected_pet" class="pd-mask" @click.self="close_detail">
                    <section
                        class="pd-panel" role="dialog" aria-modal="true"
                        :aria-label="`${selected_pet.pet_name || '小福宝'} 的宠物档案`"
                    >
                        <button type="button" class="pd-close" aria-label="关闭宠物档案" @click="close_detail">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
                        </button>
                        <div class="pd-hero">
                            <span class="pd-halo"></span>
                            <span class="pd-stage">
                                <img v-if="!detail_dress" class="pd-pet" :src="face_of(selected_pet.mood)" alt="" />
                                <img v-else class="pd-pet" :src="dress_src(detail_dress)" alt="" decoding="async" />
                                <span v-if="detail_dress" class="pd-badge"><img :src="badge_of(selected_pet.mood)" alt="" /></span>
                            </span>
                        </div>
                        <div class="pd-name">
                            {{ selected_pet.pet_name || '小福宝' }}
                            <span class="pd-lv">Lv.{{ selected_pet.level }}</span>
                        </div>
                        <div class="pd-owner">
                            <img class="avatar-fix" :src="avatar_of(selected_pet)" alt="" />
                            <span class="pd-owner-name">{{ selected_pet.nickname }}</span>
                            <span v-if="selected_pet.is_me" class="chip">我</span>
                        </div>
                        <p class="pd-mood">
                            {{ mood_text(selected_pet.mood) }} · {{ detail_dress ? '已装扮' : '初始形象' }}
                        </p>
                        <div class="pd-stats">
                            <div><b>{{ selected_pet.level }}</b><span>等级</span></div>
                            <div><b>{{ selected_pet.feed_total || 0 }}</b><span>累计投喂</span></div>
                            <div><b>{{ selected_pet.lit_days || 1 }}</b><span>点亮天数</span></div>
                            <div><b>#{{ selected_pet.rank }}</b><span>广场排名</span></div>
                        </div>
                        <p class="pd-line">
                            {{ selected_pet.nickname }} 的福宝，已经陪伴了 {{ selected_pet.lit_days || 1 }} 天。
                        </p>
                        <div class="pd-actions">
                            <button type="button" class="pd-btn primary" @click="detail_primary">
                                {{ selected_pet.is_me ? '回我的小窝' : '看看 TA 的主人' }}
                            </button>
                            <button type="button" class="pd-btn" @click="go_ai">和福宝聊聊</button>
                        </div>
                    </section>
                </div>
            </Transition>
        </Teleport>
    </div>
</template>

<script setup>
/**
 * 社区宠物中心（r78 修正）：
 * - 全服福宝数 = pet 表 COUNT(*)，不再写死 1,208
 * - 榜单与广场均为真实用户宠物；无数据时展示空状态，不编造他人昵称
 * - 我的宠物卡读取 /me/pet 的真实等级、道具、金币、点亮天数
 */
import { ref, computed, onMounted, onActivated, onDeactivated, onBeforeUnmount, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_pet } from '../api';
// 贴纸缓存版本号（r81）：与宠物页共用，避免图片优化后仍命中旧缓存
import { PET_DRESS_VER } from '../utils/asset-version.js';
import { avatar_url } from '../utils/format';
import { is_initial_look } from '../utils/pet-look.js';
import { useCoinStore } from '../stores/coin';

const router = useRouter();
const total = ref(0);
const pets = ref([]);
// 累计投喂榜（后端只返回喂过至少 1 次的 Top3）
const ranking = ref([]);
const my_rank = ref(null);
const my_pet = ref({});
const coin = useCoinStore();
const loaded = ref(false);

const mine = computed(() => {
    const m = {
        ...(my_pet.value || {}),
        ...(pets.value.find((p) => p.is_me) || {}),
    };
    /* 与宠物页一致：选了「初始形象」则屏蔽装扮（纯前端偏好） */
    if (is_initial_look()) m.dress_id = null;
    return m;
});
const mine_satiety = computed(() => (mine.value.mood === 'happy' ? 90 : (mine.value.mood === 'normal' ? 60 : 25)));

/**
 * 我的投喂榜文案：进榜显示名次；喂过但未进前三 / 从未投喂分别给引导
 * @returns {string}
 */
const mine_rank_text = computed(() => {
    if (my_rank.value) return `投喂榜第 ${my_rank.value.rank} 名 · 已喂 ${my_rank.value.feed_total} 次`;
    const fed = Number(mine.value.feed_total) || 0;
    if (fed > 0) return `已投喂 ${fed} 次 · 暂未进入前三`;
    return '还没投喂过 · 喂第一口就能上榜';
});

/**
 * 头像地址
 * @param {Object} p
 * @returns {string}
 */
function avatar_of(p) { return avatar_url(p.avatar_object_key); }

/** 装扮图地址 */
function dress_src(id) { return `/assets/pet-dress/${id}.png${PET_DRESS_VER}`; }

/**
 * 实际展示的装扮：自己选了「初始形象」时屏蔽后端仍保存的装扮
 * @param {Object} p
 * @returns {string|null}
 */
function look_dress(p) {
    if (!p) return null;
    return p.is_me && is_initial_look() ? null : p.dress_id;
}

/**
 * 心情 → 表情图（新 IP 包子三态：开心/平静/哭，避免广场满屏幽灵；
 * 与舞台状态机同一套素材，心情差异靠表情 + 文案签共同表达）
 * @param {string} mood
 * @returns {string}
 */
function face_of(mood) {
    if (mood === 'happy') return `/assets/pet/e-happy.png${PET_DRESS_VER}`;
    if (mood === 'hungry') return `/assets/pet/e-cry.png${PET_DRESS_VER}`;
    return '/assets/pet/base.png';
}

/**
 * 心情 → 状态角标（穿装扮时右上角小圆徽章，圆内是当前状态的整只小包子）
 * @param {string} mood
 * @returns {string}
 */
function badge_of(mood) {
    if (mood === 'happy') return `/assets/pet/badge/e-happy.png${PET_DRESS_VER}`;
    if (mood === 'hungry') return `/assets/pet/badge/e-cry.png${PET_DRESS_VER}`;
    return `/assets/pet/badge/base.png`;
}

/**
 * 心情 → 文案
 * @param {string} mood
 * @returns {string}
 */
function mood_text(mood) {
    if (mood === 'happy') return '刚吃饱，心情很好';
    if (mood === 'normal') return '在安静地待机';
    return '有点饿了，等投喂';
}

/**
 * 返回上一页
 */
function go_back() { router.back(); }

/* ---------------- 宠物档案 ---------------- */
const selected_pet = ref(null);

/** 档案里的装扮（自己的宠物同样遵循「初始形象」偏好） */
const detail_dress = computed(() => look_dress(selected_pet.value));

/**
 * 打开某只福宝的档案
 * @param {Object} p 广场 / 榜单里的宠物卡数据
 */
function open_pet(p) { selected_pet.value = p; }

/** 关闭档案 */
function close_detail() { selected_pet.value = null; }

/** 档案主操作：自己的回小窝，别人的看主人主页 */
function detail_primary() {
    const p = selected_pet.value;
    if (!p) return;
    close_detail();
    router.push(p.is_me ? '/pet' : `/user/${p.user_id}`);
}

/** 档案次操作：去 AI 页和福宝聊天 */
function go_ai() {
    close_detail();
    router.push('/ai');
}

/** Esc 关闭档案 */
function on_detail_keydown(e) {
    if (e.key === 'Escape') close_detail();
}

// 档案打开时锁住背景滚动，并支持 Esc 关闭；关闭/卸载时恢复
watch(selected_pet, (v) => {
    document.body.style.overflow = v ? 'hidden' : '';
    if (v) window.addEventListener('keydown', on_detail_keydown);
    else window.removeEventListener('keydown', on_detail_keydown);
});

onBeforeUnmount(() => {
    document.body.style.overflow = '';
    window.removeEventListener('keydown', on_detail_keydown);
});

/**
 * 拉取广场数据（首次进入 / keep-alive 返回时复用）
 */
async function load_community() {
    try {
        const [community, state] = await Promise.all([api_pet.community(), api_pet.state()]);
        total.value = community.total;
        pets.value = community.list;
        ranking.value = community.ranking || [];
        my_rank.value = community.my_rank || null;
        my_pet.value = state;
        // 同一份余额同步到全局 store（本页只展示，不单独维护副本）
        coin.sync(state?.coins);
    } catch (e) {
        if (!e?.toast_shown) ElMessage.error(e?.message || '宠物广场加载失败');
    } finally {
        loaded.value = true;
    }
}

onMounted(load_community);

// 从宠物小窝/任务页返回时刷新等级、投喂次数与装扮
let activated_once = false;
onActivated(() => {
    if (!activated_once) { activated_once = true; return; } // 首次进入由 onMounted 负责
    load_community();
});

// keep-alive 页面被切走时收起档案，避免遮罩与 body 滚动锁残留
onDeactivated(close_detail);
</script>

<style scoped>
/* 顶部返回头 */
.topbar { display: flex; align-items: center; justify-content: space-between; padding-top: var(--sp-3); min-height: 44px; }
.t-title { font-size: var(--text-base); font-weight: 700; letter-spacing: 0.5px; }
.t-right { font-size: var(--text-xs); color: var(--ink-2); }
.icircle.back { color: var(--ink); }

/* 我的宠物入口卡：舞台式（大贴纸 + 饱腹度条），与宠物页 UI 同源 */
.mine-entry {
    margin-top: var(--sp-4); display: flex; align-items: center; gap: var(--sp-4);
    cursor: pointer; padding: var(--sp-4); text-decoration: none; color: inherit;
}
.mine-entry:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.mine-stage {
    flex-shrink: 0; width: 84px; height: 84px; border-radius: var(--radius-16);
    background: var(--paper); border: 1.5px solid var(--line);
    display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.mine-pet { width: 68px; height: 68px; object-fit: contain; }
.mine-info { flex: 1; min-width: 0; }
.mine-info b { display: block; font-size: var(--text-sm); }
.mine-sat { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-2); }
.mine-sat .sat-bar { flex: 1; max-width: 130px; }
.mine-sub { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); }
.mine-rank { display: block; font-size: var(--text-xs); color: var(--brand); margin-top: var(--sp-1); }
.mine-cta {
    flex-shrink: 0; padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-pill);
    background: var(--brand-light); color: var(--brand-dark);
    font-size: var(--text-xs); font-weight: 700;
}
/* 饱腹度小进度条（与宠物页 sat-bar 同款口径） */
.mine-sat .sat-bar { display: inline-block; height: 7px; border-radius: var(--radius-4); background: rgba(201, 138, 30, .14); overflow: hidden; }
.mine-sat .sat-bar em { display: block; height: 100%; border-radius: var(--radius-4); background: var(--brand); }

/* 周投喂榜 Top3：展示宠物形象，点击也能看档案 */
.top3 { display: flex; gap: var(--sp-3); }
.t-card {
    flex: 1; position: relative; min-width: 0;
    background: var(--paper); border: 0; border-radius: var(--radius);
    box-shadow: var(--shadow-soft); padding: var(--sp-4) var(--sp-2);
    text-align: center; font: inherit; color: inherit; cursor: pointer;
    appearance: none; -webkit-appearance: none;
    transition: transform var(--dur-fast) var(--ease-out);
}
.t-card:hover { transform: translateY(-2px); }
.t-card:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.rank {
    position: absolute; top: 8px; left: 8px; width: 20px; height: 20px; border-radius: var(--radius-circle);
    font-size: var(--text-xs); font-weight: 800; display: flex; align-items: center; justify-content: center;
    background: var(--brand-light); color: var(--ink-3);
}
.rank.r1 { background: var(--brand); color: var(--paper); }
.rank.r2 { background: var(--sun); color: #7A5514; }
.rank.r3 { background: #F1E7D0; color: #A08550; }
.t-pet { position: relative; display: block; width: 58px; height: 58px; margin: var(--sp-2) auto 0; }
.t-pet img { width: 100%; height: 100%; object-fit: contain; display: block; }
.t-badge {
    position: absolute; top: 0; right: 0; width: 20px; height: 20px; border-radius: var(--radius-circle);
    background: #fff; border: 1px solid #F0E4D2; overflow: hidden;
}
.t-badge img { width: 100%; height: 100%; object-fit: contain; }
.t-name { display: block; font-size: var(--text-xs); margin-top: var(--sp-2); }
.t-owner {
    display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.t-count { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); }

/* 宠物广场卡流：双列网格（移动端即双列，r93） */
.p-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3); }
/* 竖版卡：宠物图占主视觉，整卡是按钮，点击打开档案 */
.p-card {
    display: flex; flex-direction: column; width: 100%; min-width: 0;
    padding: var(--sp-3); text-align: left; font: inherit; color: inherit;
    cursor: pointer; appearance: none; -webkit-appearance: none;
}
.p-card:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
/* 宠物广场方形图：圆润外框 + 贴纸 contain 完整显示（复刻 P33 .pcell 比例） */
.p-pet-wrap {
    display: block; position: relative; width: 100%; height: 128px;
    border-radius: var(--radius-16); border: 1.5px solid var(--line);
    background: linear-gradient(180deg, #FFF9E9, #FFFDF5);
    overflow: hidden;
}
.p-pet { width: 100%; height: 100%; object-fit: contain; }
.p-body { flex: 1; min-width: 0; display: flex; flex-direction: column; margin-top: var(--sp-2); }
.p-title { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
.p-name {
    flex: 1; min-width: 0;
    font-size: var(--text-sm); line-height: var(--leading-sm);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.p-lv {
    flex-shrink: 0; display: inline-flex; align-items: center; height: 20px;
    padding: 0 var(--sp-2); border-radius: var(--radius-pill);
    background: var(--brand-light); color: var(--brand-dark);
    font-size: var(--text-xs); font-style: normal; font-weight: 800;
}
.p-owner { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); min-width: 0; }
.p-owner .avatar-fix { width: 16px; height: 16px; border-radius: var(--radius-circle); flex-shrink: 0; }
.ow-name {
    font-size: var(--text-xs); color: var(--ink-2);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.p-stats { display: flex; gap: var(--sp-3); flex-wrap: wrap; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-2); }
.p-stats b { color: var(--brand); }
.p-more {
    display: block; margin-top: auto; padding-top: var(--sp-2);
    font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); text-align: right;
}

/* ===== 桌面适配（≥1200）：宽屏三列铺开 ===== */
@media (min-width: 1200px) {
    .p-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
.p-pet-wrap .p-pet.base { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.p-pet-wrap .p-dress { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
/* 状态角标：穿装扮时右上角小圆徽章（素材 assets/pet/badge/，整只小包子） */
.p-badge {
    position: absolute; top: 6px; right: 6px; z-index: 3;
    width: 26px; height: 26px; border-radius: var(--radius-circle);
    background: #fff; border: 1.5px solid #F0E4D2;
    overflow: hidden;
}
.p-badge img { width: 100%; height: 100%; object-fit: contain; display: block; }
.mine-stage { position: relative; }
.mine-stage .mine-dress { position: absolute; inset: 4px; width: calc(100% - 8px); height: calc(100% - 8px); object-fit: contain; }
/* 我的宠物卡较小（84px），角标缩小并内收避免被 overflow 裁切 */
.mine-stage .p-badge { top: 4px; right: 4px; width: 24px; height: 24px; }
.list-empty { text-align: center; font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-5) 0; }
/* 投喂榜空态（未有一笔真实投喂时不凑榜） */
.rank-empty { text-align: center; font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-4) 0 var(--sp-1); }

/* ===== 宠物档案：移动端底部抽屉 / 桌面居中 ===== */
.pd-mask {
    position: fixed; inset: 0; z-index: 9200;
    background: rgba(58, 46, 26, .46);
    display: flex; align-items: flex-end; justify-content: center;
}
.pd-panel {
    position: relative; width: 100%; max-height: 88vh; overflow-y: auto;
    background: var(--page); border-radius: var(--radius-24) var(--radius-24) 0 0;
    padding: var(--sp-5) var(--sp-4) var(--sp-6);
    animation: pd-rise var(--dur-base) var(--ease-soft);
    scrollbar-width: none; -ms-overflow-style: none;
}
.pd-panel::-webkit-scrollbar { display: none; }
.pd-close {
    position: absolute; top: var(--sp-2); right: var(--sp-2); z-index: 2;
    width: var(--control-height-touch); height: var(--control-height-touch);
    padding: 0; border: 0; background: transparent; color: var(--ink-2);
    display: flex; align-items: center; justify-content: center; cursor: pointer;
}
.pd-close::before {
    content: ''; position: absolute; width: 32px; height: 32px;
    border-radius: var(--radius-circle); background: var(--paper); box-shadow: var(--shadow-soft);
}
.pd-close svg { position: relative; z-index: 1; }
.pd-close:hover { color: var(--brand); }
.pd-close:hover::before { background: var(--brand-light); }
.pd-hero { position: relative; height: 214px; display: flex; align-items: flex-end; justify-content: center; }
.pd-halo {
    position: absolute; bottom: 0; left: 50%; transform: translateX(-50%);
    width: 230px; height: 230px; border-radius: var(--radius-circle); pointer-events: none;
    background: radial-gradient(circle, rgba(255, 233, 184, .78) 0%, rgba(255, 253, 245, 0) 68%);
}
.pd-stage { position: relative; width: 184px; height: 184px; z-index: 1; }
.pd-pet { width: 100%; height: 100%; object-fit: contain; display: block; }
.pd-badge {
    position: absolute; top: 0; right: 0; width: 36px; height: 36px;
    border-radius: var(--radius-circle); background: #fff; border: 2px solid #F0E4D2; overflow: hidden;
}
.pd-badge img { width: 100%; height: 100%; object-fit: contain; display: block; }
.pd-name {
    display: flex; align-items: center; justify-content: center; gap: var(--sp-2);
    margin-top: var(--sp-2); font-size: var(--text-lg); font-weight: 800; color: var(--ink);
}
.pd-lv {
    display: inline-flex; align-items: center; height: 20px; padding: 0 var(--sp-2);
    border-radius: var(--radius-pill); background: var(--brand-light); color: var(--brand-dark);
    font-size: var(--text-xs); font-weight: 800;
}
.pd-owner {
    display: flex; align-items: center; justify-content: center; gap: var(--sp-2);
    margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2);
}
.pd-owner .avatar-fix { width: 20px; height: 20px; border-radius: var(--radius-circle); }
.pd-owner-name { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pd-mood { text-align: center; margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); }
.pd-stats {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-2);
    margin-top: var(--sp-4); padding: var(--sp-3);
    background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius-16);
}
.pd-stats div { min-width: 0; text-align: center; }
.pd-stats b { display: block; font-size: var(--text-base); color: var(--brand-dark); }
.pd-stats span { display: block; margin-top: var(--sp-hair); font-size: var(--text-xs); color: var(--ink-2); }
.pd-line { margin-top: var(--sp-3); text-align: center; font-size: var(--text-xs); color: var(--ink-2); }
.pd-actions { display: flex; gap: var(--sp-3); margin-top: var(--sp-4); }
.pd-btn {
    flex: 1; height: var(--control-height-touch); padding: 0 var(--sp-3);
    border: 1px solid var(--line); border-radius: var(--radius-12);
    background: var(--paper); color: var(--ink);
    font-size: var(--text-sm); font-weight: 700; font-family: inherit;
    display: flex; align-items: center; justify-content: center; cursor: pointer; text-decoration: none;
    transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.pd-btn:hover { border-color: var(--brand); color: var(--brand-dark); }
.pd-btn.primary { background: var(--brand); border-color: var(--brand); color: var(--paper); }
.pd-btn.primary:hover { background: var(--brand-dark); color: var(--paper); }
.pd-fade-enter-active, .pd-fade-leave-active { transition: opacity var(--dur-base) var(--ease-out); }
.pd-fade-enter-from, .pd-fade-leave-to { opacity: 0; }
@keyframes pd-rise {
    from { opacity: .5; transform: translateY(24px); }
    to { opacity: 1; transform: translateY(0); }
}

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    .pd-mask { align-items: center; padding: var(--sp-6); }
    .pd-panel { max-width: 520px; border-radius: var(--radius-24); }
    .pd-hero { height: 250px; }
    .pd-stage { width: 210px; height: 210px; }
    .pd-halo { width: 270px; height: 270px; }
}

/* ===== 桌面适配（≥1200）：宽屏三列铺开 ===== */
</style>
