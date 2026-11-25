<template>
    <!-- 全站统一搜索弹窗：遮罩 + 顶部滑入窗口（常见 App 搜索样式） -->
    <teleport to="body">
        <transition name="sd">
            <div v-if="store.visible" class="sd-mask" @click="store.close()">
                <div class="sd-panel" role="dialog" aria-modal="true" aria-label="搜索" @click.stop>
                    <!-- 搜索输入行 -->
                    <div class="sd-bar">
                        <svg class="sd-ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                        <input
                            ref="input_ref"
                            v-model="kw"
                            type="search"
                            class="sd-input"
                            placeholder="搜食堂、档口、菜品"
                            autocomplete="off"
                            @keyup.enter="submit()"
                        >
                        <button v-if="kw" class="sd-clear" aria-label="清空" @click="kw = ''; input_ref?.focus()">
                            <el-icon :size="16"><Close /></el-icon>
                        </button>
                        <button class="sd-go" @click="submit">搜索</button>
                        <button class="sd-cancel" @click="store.close()">取消</button>
                    </div>

                    <!-- 搜索历史 -->
                    <div v-if="history.length" class="sd-sec">
                        <div class="sd-sec-head">
                            <b>搜索历史</b>
                            <button class="sd-clear-all" @click="clear_history">清空</button>
                        </div>
                        <div class="sd-words">
                            <button v-for="(h, i) in history" :key="i" class="sd-word" @click="submit(h)">{{ h }}</button>
                        </div>
                    </div>

                    <!-- 热门搜索（真实接口） -->
                    <div v-if="hot.length" class="sd-sec">
                        <div class="sd-sec-head"><b>热门搜索</b></div>
                        <div class="sd-words">
                            <button v-for="(h, i) in hot" :key="i" class="sd-word hot" @click="submit(h)">
                                <i v-if="i < 3" class="sd-rank">{{ i + 1 }}</i>{{ h }}
                            </button>
                        </div>
                    </div>
                    <p v-else class="sd-tip">输入关键词，回车搜索食堂、档口或菜品</p>

                    <!-- 大家都在吃：榜单前 20 家，带图卡片，点击直达对应点位/档口/菜品详情 -->
                    <div v-if="picks.length" class="sd-sec sd-picks-sec">
                        <div class="sd-sec-head">
                            <b>大家都在吃</b>
                        </div>
                        <div class="sd-picks">
                            <button
                                v-for="p in picks" :key="p.key" type="button" class="sd-pick"
                                :title="`${p.name}${p.sub ? ' · ' + p.sub : ''}`" @click="go_pick(p)"
                            >
                                <span class="pick-cover">
                                    <img v-if="p.img" :src="p.img" :alt="p.name" loading="lazy"
                                        @error="p.img = ''">
                                    <span v-else class="pick-fallback">{{ (p.name || '荐').slice(0, 1) }}</span>
                                    <!-- 评分角标压在图上，扫视时先看到分数 -->
                                    <span v-if="p.score" class="pick-badge">★ {{ fmt_score(p.score) }}</span>
                                </span>
                                <span class="pick-main">
                                    <b class="pick-name">{{ p.name }}</b>
                                    <span class="pick-meta">{{ p.meta }}</span>
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </transition>
    </teleport>
</template>

<script setup>
/**
 * 全站统一搜索弹窗：所有页面的搜索入口都调起本组件（通过 search store）。
 * 热搜来自真实接口 /search/hot；历史复用 localStorage 的 dafu_search_history，
 * 与搜索结果页共用一份数据，避免两套历史互不一致。
 */
import { ref, watch, nextTick, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { Close } from '@element-plus/icons-vue';
import { useSearchStore } from '../stores/search';
import { api_content } from '../api';
import { cover_url, fmt_score } from '../utils/format';
import { use_escape_close } from '../utils/escape';

const store = useSearchStore();
const router = useRouter();
const kw = ref('');
const input_ref = ref(null);
const hot = ref([]);
const history = ref([]);
const picks = ref([]);          // 「大家都在吃」带图卡片
let picks_loaded = false;       // 会话内只拉一次（弹窗反复开关不重复请求）
const HISTORY_KEY = 'dafu_search_history';
const HISTORY_MAX = 10;

/** 读本机历史（与结果页同一 key） */
function load_history() {
    try {
        const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
        history.value = Array.isArray(raw) ? raw.slice(0, HISTORY_MAX) : [];
    } catch { history.value = []; }
}

/** 写一条历史（去重、置顶、限量） */
function push_history(word) {
    const t = String(word || '').trim();
    if (!t) return;
    const next = [t, ...history.value.filter((x) => x !== t)].slice(0, HISTORY_MAX);
    history.value = next;
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* 隐私模式忽略 */ }
}

/** 清空历史（含本地存储，结果页下次进入也会同步） */
function clear_history() {
    history.value = [];
    try { localStorage.removeItem(HISTORY_KEY); } catch { /* 忽略 */ }
}

/** 加载热搜 */
async function load_hot() {
    try {
        const words = await api_content.hot_keywords();
        if (Array.isArray(words)) hot.value = words.slice(0, 8);
    } catch { hot.value = []; }
}

/**
 * 加载「大家都在吃」带图卡片（榜单前 20，一次性加载完）
 *
 * 数据源：个性化推荐 + 全周期口碑榜（热门/评分/点赞）并行拉取后合并去重，
 * 顺序即榜单位次，凑满 20 家一次性渲染；板块内部滚动浏览，不再分页/展开。
 *
 * ⚠ 只取「真实图」的对象（r94-c）：
 *   库里有 36 个档口 / 26 道菜 / 18 个点位仍是 `preset:*` 插画占位（校内食堂档口源库无菜单、
 *   beta-gaps 外卖菜用预设图），CodeHub 真实图库里也查不到这些名字 —— 补不出来。
 *   这个板块的定位是「有图才吸引点击」，混进插画会显得整块都是假的，
 *   所以直接把 `preset:` 项过滤掉：宁可少几张，也不拿插画凑数。
 */
async function load_picks() {
    if (picks_loaded) return;
    try {
        const [rec, hot, score, like, dish_page] = await Promise.all([
            api_content.recommendations(),
            api_content.rankings({ period: 'all', dim: 'hot' }),
            api_content.rankings({ period: 'all', dim: 'score' }),
            api_content.rankings({ period: 'all', dim: 'like' }),
            api_content.dishes({ sort: 'hot', page: 1, pageSize: 20 }),
        ]);
        // 榜单行 → 与推荐卡一致的结构（榜单 id 即档口 id，评分字段为 ratingAvg）
        const from_rank = (list) => (Array.isArray(list) ? list : []).map((r) => ({
            subjectType: 1,
            subjectId: r.id,
            name: r.name,
            cover: r.coverObjectKey,
            avgScore: r.ratingAvg,
            category: r.category,
            avgPrice: r.avgPrice,
            subtitle: r.canteenName && r.canteenName !== r.name ? r.canteenName : '',
        }));
        // 热门菜品补位（菜品接口是 snake_case）：真实图充足，保证稳定凑满 20 张
        const dishes = Array.isArray(dish_page) ? dish_page : (dish_page?.list || []);
        const from_dish = dishes.map((r) => ({
            subjectType: 0,
            subjectId: r.id,
            name: r.name,
            cover: r.cover_object_key,
            avgScore: r.rating_avg,
            avgPrice: r.price,
            subtitle: r.station_name || '',
        }));
        // 顺序即榜单位次：口碑推荐 → 榜单 → 热门菜品补位
        const merged = [
            ...(rec?.top || []), ...(rec?.forYou || []),
            ...from_rank(hot), ...from_rank(score), ...from_rank(like),
            ...from_dish,
        ];
        const seen = new Set();
        const rows = [];
        for (const r of merged) {
            if (!r || !r.name || !r.cover) continue;
            if (String(r.cover).startsWith('preset:')) continue;   // 插画占位一律跳过
            const key = `${r.subjectType ?? 1}-${r.subjectId ?? r.name}`;
            if (seen.has(key)) continue;
            seen.add(key);
            rows.push(r);
        }
        // 固定展示榜单前 20 家（一次性加载完，板块内部滚动浏览）
        picks.value = rows.slice(0, 20).map((r, i) => {
            const subject_type = Number(r.subjectType ?? 1);
            /* 副标拼装：价格 + 品类优先（信息量最大）；
             * 兜底才用 subtitle，且必须剔除与店名重复的段 ——
             * 后端 subtitle 形如「壹品豆花 · 综合」，直接拼上去会出现「壹品豆花 · 壹品豆花 · 综合」。
             */
            const bits = [];
            // 菜品按份计价，档口/点位按人均；菜品再补上所属档口，信息更完整
            if (r.avgPrice) bits.push(`¥${Math.round(Number(r.avgPrice))}${subject_type === 0 ? '/份' : '/人'}`);
            if (r.category) bits.push(String(r.category));
            if (subject_type === 0 && r.subtitle) bits.push(String(r.subtitle));
            if (!bits.length && r.subtitle) {
                const parts = String(r.subtitle).split('·').map((s) => s.trim())
                    .filter((s) => s && s !== String(r.name).trim());
                if (parts.length) bits.push(parts.join(' · '));
            }
            return {
                key: `${subject_type}-${r.subjectId ?? i}`,
                name: r.name,
                sub: r.subtitle || '',
                score: Number(r.avgScore) || 0,
                meta: bits.join(' · ') || '校园口碑好店',
                img: cover_url(r.cover),
                subjectType: subject_type,
                subjectId: r.subjectId,
            };
        });
        picks_loaded = true;
    } catch { picks.value = []; }
}

/**
 * 点击卡片：按对象类型进对应详情页
 * @param {{subjectType:number, subjectId:number}} p
 */
function go_pick(p) {
    store.close();
    const id = Number(p.subjectId);
    if (!id) return;
    // 0 菜品 / 1 档口 / 2 食区（与首页推荐卡同一映射口径）
    router.push([`/dish/${id}`, `/station/${id}`, `/canteen/${id}`][p.subjectType] || '/list');
}

/** 执行搜索：写历史 → 跳结果页 → 关弹窗 */
function submit(word) {
    // 只接受字符串关键词；事件对象（@click="submit" 等误传）一律回退到输入框值
    const raw = typeof word === 'string' ? word : kw.value;
    const t = String(raw ?? '').trim();
    if (!t) { input_ref.value?.focus(); return; }
    push_history(t);
    store.close();
    router.push({ path: '/search', query: { q: t } });
}

// 打开时预填关键词、聚焦输入、刷新历史与热搜
watch(() => store.visible, async (v) => {
    if (v) {
        kw.value = store.initialKeyword || '';
        load_history();
        load_hot();
        load_picks();
        await nextTick();
        input_ref.value?.focus();
    }
});

onMounted(() => { load_history(); load_hot(); load_picks(); });
// Esc（含 Android 返回键）关闭搜索弹窗
use_escape_close(() => store.visible, () => store.close());
</script>

<style scoped>
.sd-mask {
    position: fixed;
    inset: 0;
    z-index: 3000; /* 高于顶栏/底部导航/悬浮 AI */
    background: rgba(58, 46, 26, .34);
    -webkit-backdrop-filter: blur(3px);
    backdrop-filter: blur(3px);
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: max(var(--sp-4), env(safe-area-inset-top)) var(--sp-4) var(--sp-4);
}
.sd-panel {
    width: min(560px, 100%);
    background: linear-gradient(180deg, rgba(255, 253, 245, .98), rgba(250, 244, 227, .96));
    border: 1px solid var(--glass-line, rgba(255, 255, 255, .86));
    border-radius: var(--radius-16);
    box-shadow: 0 24px 64px rgba(140, 110, 60, .24), inset 0 1px 0 rgba(255, 255, 255, .9);
    padding: var(--sp-4);
    max-height: min(80vh, 640px);
    overflow-y: auto;
}
.sd-bar { display: flex; align-items: center; gap: var(--sp-2); }
.sd-ico { color: var(--ink-3, #8A7A60); flex-shrink: 0; }
.sd-input {
    flex: 1;
    min-width: 0;
    height: 38px;
    padding: 0 var(--sp-3);
    font-size: var(--text-sm);
    color: var(--ink);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-12);
    outline: none;
    transition: border-color var(--dur-page) var(--ease-soft), box-shadow var(--dur-page) var(--ease-soft);
}
.sd-input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(201, 138, 30, .12); }
.sd-input::-webkit-search-cancel-button { display: none; }
.sd-clear { border: none; background: none; color: var(--ink-3); padding: var(--sp-1); cursor: pointer; flex-shrink: 0; }
.sd-go {
    flex-shrink: 0; height: 38px; padding: 0 var(--sp-5); border: none; border-radius: var(--radius-12);
    background: var(--brand); color: var(--paper); font-size: var(--text-sm); font-weight: 700; cursor: pointer;
    transition: transform var(--dur-base) var(--ease-soft), box-shadow var(--dur-base) var(--ease-soft);
}
.sd-go:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(201, 138, 30, .28); }
.sd-cancel {
    flex-shrink: 0; height: 38px; padding: 0 var(--sp-2); border: none; background: none;
    color: var(--ink-2); font-size: var(--text-sm); cursor: pointer;
}
.sd-sec { margin-top: var(--sp-5); }
.sd-sec-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--sp-3); }
.sd-sec-head b { font-size: var(--text-sm); color: var(--ink); }
.sd-clear-all { border: none; background: none; color: var(--ink-3); font-size: var(--text-xs); cursor: pointer; }
.sd-words { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
.sd-word {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    font-size: var(--text-xs); color: var(--ink-2); background: var(--paper);
    border: 1px solid var(--line); border-radius: var(--radius-pill); padding: var(--sp-2) var(--sp-3); cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-soft);
}
.sd-word:hover { color: var(--brand-dark); border-color: var(--brand); background: var(--brand-light); transform: translateY(-1px); }
.sd-word.hot { color: var(--ink); }
.sd-rank { font-style: normal; font-size: var(--text-xs); font-weight: 800; color: var(--paper); background: var(--brand); border-radius: var(--radius-circle); width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; }
.sd-rank:not(:first-child) { background: #D9B676; }
.sd-tip { margin: var(--sp-4) var(--sp-hair) var(--sp-1); font-size: var(--text-xs); color: var(--ink-3); }

/* ===== 大家都在吃：带图卡片列表（榜单前 20 家，板块内竖直滚动） =====
 *
 *   ① 板块设 max-height，超出在**板块内部**竖直滚动，不把整个弹窗撑长；
 *   ② overscroll-behavior: contain —— 滚到底不把滚动传给外层弹窗，避免「滚着滚着弹窗跟着跑」；
 *   ③ 列数随宽度走：桌面 3 列 / 移动 2 列。
 */
.sd-picks-sec { margin-top: var(--sp-4); }
.sd-picks {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
    gap: var(--sp-3);
    max-height: 316px;                                  /* 板块限高，内部滚动浏览全部 20 家 */
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;                        /* 滚到底不带动外层弹窗 */
    padding: var(--sp-hair) var(--sp-hair) var(--sp-hair) var(--sp-hair);
    /* 滚动条隐藏（用户明确要求「滚轮隐藏」）：仍可滚，只是不显示条 */
    scrollbar-width: none;                               /* Firefox */
    -ms-overflow-style: none;                            /* 旧 Edge/IE */
    scroll-snap-type: y proximity;
}
.sd-picks::-webkit-scrollbar { display: none; }           /* Chrome / Safari */
/* 单张卡：macOS 卡面语言 —— 细边 + 柔和阴影 + hover 微抬 */
.sd-pick {
    display: flex; flex-direction: column; gap: var(--sp-2);
    min-width: 0;
    padding: 0; border: none; background: none;
    text-align: left; cursor: pointer;
    scroll-snap-align: start;
    transition: transform var(--dur-base) var(--ease-soft);
}
.sd-pick:hover { transform: translateY(-2px); }
.pick-cover {
    position: relative;
    display: block;
    width: 100%;                                        /* 跟随网格列宽 */
    aspect-ratio: 16 / 10;                              /* 比固定高更好：列数变化时不变形 */
    border-radius: var(--radius-12);
    overflow: hidden;
    background: var(--page);
    border: 1px solid var(--line);
    box-shadow: 0 2px 8px rgba(140, 110, 60, .10);
    transition: box-shadow var(--dur-base) var(--ease-soft);
}
.sd-pick:hover .pick-cover { box-shadow: 0 6px 18px rgba(140, 110, 60, .18); }
.pick-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pick-fallback {
    display: flex; align-items: center; justify-content: center;
    width: 100%; height: 100%;
    font-size: var(--text-xl); color: var(--ink-3); background: var(--page);
}
/* 评分角标：压在图片右下，半透明深底 + 白字，任何图上都看得清 */
.pick-badge {
    position: absolute; right: 6px; bottom: 6px;
    padding: 1px var(--sp-2); border-radius: var(--radius-pill);
    background: rgba(40, 30, 12, .58);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    color: #FFF7E6; font-size: var(--text-xs); font-weight: 800;
    line-height: var(--leading-xs); letter-spacing: .2px;
}
.pick-main { display: flex; flex-direction: column; gap: var(--sp-hair); min-width: 0; }
.pick-name {
    font-size: var(--text-xs); color: var(--ink); font-weight: 700;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.pick-meta {
    font-size: var(--text-xs); color: var(--ink-2);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* 弹窗入场：从顶部滑入 + 轻微缩放，与全站 mac-pop 动效同一语言 */
.sd-enter-active { transition: opacity var(--dur-base) var(--ease-soft); }
.sd-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.sd-enter-from, .sd-leave-to { opacity: 0; }
.sd-enter-active .sd-panel { transition: transform var(--dur-slow) var(--ease-soft); }
.sd-enter-from .sd-panel { transform: translateY(-18px) scale(.98); }

@media (max-width: 768px) {
    .sd-mask { padding: max(var(--sp-3), env(safe-area-inset-top)) var(--sp-3) var(--sp-3); }
    .sd-panel { border-radius: var(--radius-16); padding: var(--sp-3); }
    .sd-cancel { display: none; } /* 移动端点遮罩即可关闭，省出输入宽度 */
    /* 移动端：列宽基准降到 132px → 355px 内容区自然折成 2 列（不会再挤成 3 列） */
    .sd-picks {
        grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
        max-height: 312px;          /* 2 行（141×2 + 间隙）+ 露出一行，明确提示「下面还有」 */
        gap: var(--sp-3);
    }
    .pick-cover { border-radius: var(--radius-8); }
}
@media (prefers-reduced-motion: reduce) {
    .sd-enter-active, .sd-leave-active, .sd-enter-active .sd-panel { transition: none; }
    .sd-go:hover, .sd-word:hover, .sd-pick:hover { transform: none; }
}
</style>
