<template>
    <div class="page-wrap wheel-page">
        <!-- 顶部标题栏：返回 + 页名 -->
        <PageHeader title="餐品转盘" />

        <!-- 结果卡（对齐 P16a 店铺卡；图片 object-fit:contain 完整显示，修改说明 C14） -->
        <div ref="result_card" class="card shop-card fade-up">
            <span class="cap">今晚吃什么 · 转一下</span>
            <template v-if="result">
                <div class="dish-cover">
                    <img v-if="result.img" :src="result.img" :alt="result.name" />
                    <span v-else class="img-fallback">{{ result.name[0] }}</span>
                </div>
                <b class="dish-name">{{ result.name }}</b>
                <div class="dish-sub">
                    <template v-if="result.station">{{ result.station }} · </template><span class="rate">★ {{ result.rating }}</span>
                </div>
                <button class="btn-primary go-station" :disabled="!can_go" @click="go_result">去看看</button>
            </template>
            <template v-else>
                <div class="dish-cover idle">
                    <img src="/assets/spare/R25.png" alt="待开转" />
                </div>
                <b class="dish-name">{{ spinning ? '转动中…' : (items.length >= 2 ? '等你来转' : '正在准备热门菜品…') }}</b>
                <div class="dish-sub">{{ items.length >= 2 ? '点击下方「开转」试试手气' : '从热门榜单为你挑选候选' }}</div>
            </template>
        </div>

        <div class="tip-row">点击中心「开转」开始 · 转完自动带到结果</div>

        <!-- 转盘：conic-gradient 动态分区（随候选数量变化）+ transform rotate 缓动停针 -->
        <div class="wheelwrap">
            <span class="pin"></span>
            <div class="wheel" :style="{ background: `conic-gradient(from ${-SEG / 2}deg, ${sectors})`, transform: `rotate(${deg}deg)` }">
                <span
                    v-for="(it, i) in items" :key="it.name + i" class="wlabel"
                    :style="[label_pos(i), { transform: `translate(-50%, -50%) rotate(${-deg}deg)` }]"
                >{{ it.name }}</span>
            </div>
            <button class="go" :disabled="spinning || items.length < 2" aria-label="开转" @click="spin">{{ spinning ? '…' : '开转' }}</button>
        </div>

        <!-- 候选管理 + 再转一次 -->
        <div class="ops">
            <button class="btn-ghost mgr-btn" @click="open_mgr">管理转盘 · 自定义候选</button>
            <button class="btn-ghost" :disabled="spinning || items.length < 2" @click="spin">再转一次</button>
        </div>

        <p class="compliance-note">转盘结果由本地随机生成，仅供选择困难时娱乐参考</p>

        <!-- 候选管理弹窗：上下单列排布（当前候选 → 从收藏夹添加） -->
        <div v-if="mgr_open" class="mgr-mask" @click.self="mgr_open = false">
            <div class="mgr-panel" role="dialog" aria-modal="true" aria-label="转盘候选">
                <div class="sp-head">
                    <div class="sp-title">
                        <b>转盘候选</b>
                        <p>每次从日榜前 20 名随机推荐 8 个，可自由增删</p>
                    </div>
                    <span class="sp-close" aria-label="关闭" @click="mgr_open = false">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </span>
                </div>
                <div class="mgr-cols">
                    <section class="mgr-col">
                        <div class="sp-sec">
                            当前候选 <span>{{ items.length }}/12 · 至少保留 2 个</span>
                            <button class="rec-btn" :disabled="rank_loading" @click="recommend_items">
                                {{ rank_loading ? '推荐中…' : '推荐' }}
                            </button>
                        </div>
                        <div v-if="items.length" class="face-grid">
                            <div v-for="(it, i) in items" :key="it.name + i" class="sg" title="查看详情" @click="go_item(it)">
                                <span v-if="items.length > 2" class="sg-del" title="移出转盘" @click.stop="del_item(i)">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
                                </span>
                                <span class="sg-img">
                                    <img v-if="it.img" :src="it.img" :alt="it.name" />
                                    <span v-else class="sg-ph">{{ it.name[0] }}</span>
                                </span>
                                <div class="nm">{{ it.name }}</div>
                                <div class="tg">★ {{ it.rating }}</div>
                            </div>
                        </div>
                        <div v-else class="fav-empty">正在从日榜挑选候选…</div>
                    </section>
                    <section class="mgr-col">
                        <div class="sp-sec">从收藏夹添加 <span>{{ fav_list.length }} 个 · 点卡片看详情，右上角 ＋ 加入</span></div>
                        <div v-if="fav_list.length" class="face-grid fav-grid">
                            <div
                                v-for="f in fav_list" :key="`${f.subject_type}-${f.subject_id}`"
                                class="sg" :class="{ on: in_wheel(f) }" title="查看详情" @click="go_fav(f)"
                            >
                                <span class="sg-add" :class="{ done: in_wheel(f) }" :title="in_wheel(f) ? '已在转盘' : '加入转盘'" @click.stop="add_fav(f)">
                                    {{ in_wheel(f) ? '✓' : '＋' }}
                                </span>
                                <span class="sg-img">
                                    <img v-if="f.img" :src="f.img" :alt="f.subject_name" />
                                    <span v-else class="sg-ph">{{ f.subject_name[0] }}</span>
                                </span>
                                <div class="nm">{{ f.subject_name }}</div>
                                <div class="tg">{{ type_text(f.subject_type) }} · ★ {{ f.rating_avg }}</div>
                            </div>
                        </div>
                        <div v-else class="fav-empty">暂无收藏，去菜品 / 档口页收藏后回来添加</div>
                    </section>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
/**
 * 餐品转盘（对齐 P16a-餐品转盘.html，r48 起支持自定义候选）
 * CSS 转盘：conic-gradient 动态分区（随候选数量 2-12 变化）+ transform rotate 缓动停针 + 中心「开转」；
 * 默认候选取日榜（近 1 天·人气）前 20 名随机 8 个，带真实档口 id，点候选/结果直达详情；
 * 用户增删后写入 localStorage；弹窗内「推荐」重新从日榜随机 8 个，也可从收藏夹添加。
 * 转完自动平滑滚到结果卡（页面竖直顺序阅读结果）；结果按对象类型跳对应详情。
 */

import PageHeader from '../components/page-header.vue';
import { ref, computed, nextTick, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api_favorite, api_content } from '../api';
import { use_escape_close } from '../utils/escape';

const router = useRouter();

/* -------- 候选数据（日榜随机 8 个 + 用户自定义持久化） -------- */

// 用户自定义候选持久化键：v2 起默认候选不再落本地，避免旧默认把转盘锁死
const LS_KEY = 'dafu_wheel_items_v2';
// 推荐池：日榜前 20 名中随机取 8 个
const RANK_POOL_SIZE = 20;
const RANK_PICK_SIZE = 8;

/**
 * 读取本地候选：只认用户自定义（带真实对象 id）且不少于 2 项
 * 历史无 id 的兜底候选不算自定义，直接丢弃改走热门菜品
 */
function load_items() {
    try {
        const arr = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
        if (!Array.isArray(arr)) return [];
        const valid = arr.filter((it) => it && it.name && it.fav_type != null && it.fav_id != null);
        return valid.length >= 2 ? valid : [];
    } catch {
        return [];
    }
}

const items = ref(load_items());
const rank_loading = ref(false);

/**
 * Fisher-Yates 洗牌后取前 n 个（不修改原数组）
 */
function shuffle_pick(arr, n) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
}

/**
 * 拉取日榜（近 1 天·人气）前 20 名，随机取 8 个作为推荐候选
 * 日榜为空时兜底热门菜品；接口失败保留当前候选
 */
async function load_rank_items() {
    if (rank_loading.value) return;
    rank_loading.value = true;
    try {
        const rows = await api_content.rankings({ period: 'day', dim: 'hot', limit: RANK_POOL_SIZE });
        let pool = (rows || []).map((r) => ({
            name: r.name,
            img: img_url(r.coverObjectKey),
            station: [r.canteenName, r.category].filter(Boolean).join(' · '),
            rating: Number(r.ratingAvg) > 0 ? Number(r.ratingAvg).toFixed(1) : '—',
            fav_type: 1,
            fav_id: r.id,
        }));
        if (pool.length < 2) {
            const res = await api_content.dishes({ pageSize: RANK_POOL_SIZE, sort: 'hot', businessStatus: 'open' });
            const list = res && Array.isArray(res.list) ? res.list : (Array.isArray(res) ? res : []);
            pool = list.map((d) => ({
                name: d.name,
                img: img_url(d.cover_object_key),
                station: d.station_name || d.canteen_name || '',
                rating: Number(d.rating_avg) > 0 ? Number(d.rating_avg).toFixed(1) : '—',
                fav_type: 0,
                fav_id: d.id,
            }));
        }
        if (pool.length >= 2) items.value = shuffle_pick(pool, RANK_PICK_SIZE);
    } catch { /* 接口不可用时保留已有候选 */ }
    finally {
        rank_loading.value = false;
    }
}

/**
 * 持久化候选到 localStorage
 */
function save_items() {
    localStorage.setItem(LS_KEY, JSON.stringify(items.value));
}

/**
 * 图片地址归一：对象键走 /img 代理；preset: 前缀（种子预设封面）走 /preset-cover 静态素材，
 * 与 utils/format.cover_url 同口径——否则档口/菜品封面为预设封面时转盘会裂图
 * @param {string|null} key
 * @returns {string}
 */
function img_url(key) {
    if (!key) return '';
    const s = String(key);
    if (s.startsWith('/') || s.startsWith('http')) return s;
    if (s.startsWith('preset:')) return `/preset-cover/${s.slice(7)}.svg`;
    return `/img/${s}`;
}

/* ---------------- 转盘几何（随候选数量动态变化） ---------------- */

const SEG = computed(() => (items.value.length ? 360 / items.value.length : 0)); // 每分区角度
// 分区交替淡金/卡面：from -SEG/2 保证分区 i 中心位于 i*SEG°；候选加载中先铺纯色盘面
const sectors = computed(() =>
    items.value.length
        ? items.value.map((_, i) => `${i % 2 ? 'var(--paper)' : 'var(--brand-light)'} ${(i * SEG.value).toFixed(3)}deg ${((i + 1) * SEG.value).toFixed(3)}deg`).join(', ')
        : 'var(--brand-light) 0deg 360deg'
);

const deg = ref(0);
const spinning = ref(false);
const result = ref(null);
const result_card = ref(null); // 结果卡引用：转完平滑滚到此处

/**
 * 分区标签定位：按扇区中心角极坐标换算（0 号分区中心固定在正上方）；
 * 候选较多时半径外移避免文字重叠
 * @param {number} i - 分区序号
 */
function label_pos(i) {
    const r = items.value.length > 8 ? 116 : 104;
    const angle = ((i * SEG.value - 90) * Math.PI) / 180;
    return {
        left: `${157 + r * Math.cos(angle)}px`,
        top: `${157 + r * Math.sin(angle)}px`,
    };
}

/**
 * 开转：随机目标分区，累计 5 整圈后停在指针处；停稳后出结果并平滑滚到结果卡（竖直顺序阅读）
 */
function spin() {
    if (spinning.value || items.value.length < 2) return;
    spinning.value = true;
    result.value = null;
    const seg = Math.floor(Math.random() * items.value.length);
    // 按当前累计角度求增量，保证最终绝对角度恰好把目标扇区中心停在指针下方
    // （旧实现直接累加 360 - seg*SEG，多转几次后余数与目标扇区不一致，导致指针与结果卡不符）
    const cur = ((deg.value % 360) + 360) % 360;
    const target = ((360 - seg * SEG.value) % 360 + 360) % 360;
    deg.value += 5 * 360 + ((target - cur + 360) % 360);
    // 与 CSS transition 3s 对齐，停稳后再出结果卡
    setTimeout(() => {
        result.value = items.value[seg];
        spinning.value = false;
        nextTick(() => result_card.value?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }, 3100);
}

/**
 * 结果是否可跳转：真实收藏/菜品走详情，兜底候选走搜索
 */
const can_go = computed(() => !!result.value);

/**
 * 结果跳转：有真实 id 时按类型跳详情（0 菜品 / 1 档口 / 2 点位）；否则按菜名搜索
 */
function go_result() {
    const r = result.value;
    if (!r) return;
    if (r.fav_type != null && r.fav_id != null) {
        const path = [`/dish/${r.fav_id}`, `/station/${r.fav_id}`, `/canteen/${r.fav_id}`][r.fav_type];
        if (path) {
            router.push(path);
            return;
        }
    }
    router.push({ path: '/search', query: { kw: r.name } });
}

/**
 * 返回上一页（从哪里进来就回到哪里）
 */
function go_back() {
    router.back();
}

/* ---------------- 候选管理（推荐 / 删除 / 收藏夹添加） ---------------- */

const mgr_open = ref(false);
use_escape_close(() => mgr_open.value, () => { mgr_open.value = false; });
const fav_list = ref([]); // 收藏列表（首次打开拉取缓存）
const fav_loaded = ref(false);

/**
 * 收藏对象类型文案（0 菜品 / 1 档口 / 2 点位）
 */
function type_text(t) {
    return ['菜品', '档口', '点位'][t] || '点位';
}

/**
 * 打开管理弹层：首次拉取我的收藏（GET /me/favorites，含类型/评分）
 */
async function open_mgr() {
    mgr_open.value = true;
    if (!fav_loaded.value) {
        try {
            // http 拦截器已解包 {code,msg,data}，这里直接拿 rows（数组或分页对象）
            const res = await api_favorite.mine();
            const rows = Array.isArray(res) ? res : (res && res.list) || [];
            // T-09 分组化后只允许「想吃」组进转盘池（此前全库 listType 均为 0 故无感）
            fav_list.value = rows
                .filter((f) => f.subject_name && Number(f.list_type ?? f.listType ?? 0) === 0)
                .map((f) => ({ ...f, img: img_url(f.subject_cover) }));
        } catch {
            fav_list.value = [];
        }
        fav_loaded.value = true;
    }
}

/**
 * 收藏是否已加入转盘
 */
function in_wheel(f) {
    return items.value.some((it) => it.fav_type === f.subject_type && it.fav_id === f.subject_id);
}

/**
 * 加入收藏项到转盘（上限 12，去重）
 */
function add_fav(f) {
    if (items.value.length >= 12 || in_wheel(f)) return;
    items.value.push({
        name: f.subject_name,
        img: f.img || '',
        fav_type: f.subject_type,
        fav_id: f.subject_id,
        rating: Number(f.rating_avg || 0),
    });
    save_items();
}

/**
 * 移出候选（至少保留 2 个）
 */
function del_item(i) {
    if (items.value.length <= 2) return;
    items.value.splice(i, 1);
    save_items();
}

/**
 * 重新推荐：清掉用户自定义，从日榜前 20 重新随机 8 个
 */
async function recommend_items() {
    localStorage.removeItem(LS_KEY);
    await load_rank_items();
}

/**
 * 候选/收藏卡片跳详情：菜品 / 档口 / 点位按类型直达，缺失 id 时退回搜索
 * @param {number} t - 0 菜品 / 1 档口 / 2 点位
 * @param {number} id
 * @param {string} name
 */
function go_target(t, id, name) {
    const prefix = ['/dish/', '/station/', '/canteen/'][t];
    if (prefix && id != null) {
        mgr_open.value = false;
        router.push(prefix + id);
        return;
    }
    router.push({ path: '/search', query: { kw: name } });
}

/**
 * 当前候选点击 → 详情
 * @param {Object} it
 */
function go_item(it) {
    go_target(it.fav_type, it.fav_id, it.name);
}

/**
 * 收藏项点击 → 详情
 * @param {Object} f
 */
function go_fav(f) {
    go_target(f.subject_type, f.subject_id, f.subject_name);
}

onMounted(() => {
    if (!items.value.length) load_rank_items();
});
</script>

<style scoped>
.wheel-page { padding-bottom: var(--sp-2); }

/* 顶部标题栏 */

/* ===== 结果卡：居中店铺卡 ===== */
.shop-card { margin-top: var(--sp-2); text-align: center; }
.cap { display: block; font-size: var(--text-xs); color: var(--ink-2); letter-spacing: 1px; font-weight: 400; }
/* 结果图：整幅铺满卡片宽度，避免 contain 留白造成的“相框感” */
.dish-cover {
    width: 100%; height: 156px; margin-top: var(--sp-3);
    border-radius: var(--radius); overflow: hidden;
    background: var(--brand-light);
    display: flex; align-items: center; justify-content: center;
}
.dish-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
/* 待开转装饰插画（备用精修 R25）：完整显示，不裁切 */
.dish-cover.idle { background: var(--brand-light); }
.dish-cover.idle img { object-fit: contain; padding: var(--sp-2) 0; opacity: .95; }
/* 无图时的大号首字占位 */
.img-fallback { font-size: var(--text-display-1); font-weight: 800; color: var(--brand-dark); }
.dish-name { display: block; font-size: var(--text-lg); font-weight: 800; margin-top: var(--sp-2); }
.dish-sub { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-2); font-weight: 400; }
.rate { color: var(--star); font-weight: 700; }
.go-station { margin-top: var(--sp-3); }
/* 默认候选无真实详情 id：置灰不可点，且悬停不变化 */
.go-station:disabled { opacity: .5; cursor: not-allowed; }
.go-station:disabled:hover { background: var(--brand); }

.tip-row { text-align: center; font-size: var(--text-xs); color: var(--ink-3); margin-top: var(--sp-4); font-weight: 400; }

/* ===== 转盘 ===== */
.wheelwrap { position: relative; width: 314px; height: 314px; margin: var(--sp-5) auto 0; }
.wheel {
    width: 314px; height: 314px; border-radius: var(--radius-circle);
    border: 8px solid var(--paper);
    box-shadow: 0 8px 40px rgba(140, 110, 60, 0.16);
    position: relative;
    transition: transform var(--dur-spin) var(--ease-spin);
    /* 8 分区交替淡金/卡面，from -22.5deg 使分区中心对准指针 */
    background: conic-gradient(from -22.5deg, var(--brand-light) 0 45deg, var(--paper) 45deg 90deg, var(--brand-light) 90deg 135deg, var(--paper) 135deg 180deg, var(--brand-light) 180deg 225deg, var(--paper) 225deg 270deg, var(--brand-light) 270deg 315deg, var(--paper) 315deg 360deg);
}
/* 分区标签：环形水平排布 */
.wlabel {
    position: absolute; font-size: var(--text-xs); font-weight: 700; color: #5C4A2E;
    transform: translate(-50%, -50%);
    background: rgba(255, 253, 245, 0.78); padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-sm);
    white-space: nowrap;
    /* 与转盘同节奏反向旋转，保证文字始终水平可读 */
    transition: transform var(--dur-spin) var(--ease-spin);
    will-change: transform;
}
/* 中心「开转」按钮：正圆图标钮（规范允许） */
.go {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: 58px; height: 58px; border-radius: var(--radius-circle);
    background: var(--brand); color: var(--paper);
    display: flex; align-items: center; justify-content: center;
    font-size: var(--text-base); font-weight: 800; font-family: inherit;
    border: 4px solid var(--paper); cursor: pointer; z-index: 3;
    box-shadow: 0 4px 14px rgba(140, 110, 60, 0.35);
    transition: background var(--dur-fast) var(--ease-out);
}
.go:hover:not(:disabled) { background: var(--brand-dark); }
.go:disabled { opacity: .7; cursor: default; }
/* 顶部指针 */
.pin {
    position: absolute; left: 50%; top: -9px; transform: translateX(-50%);
    width: 0; height: 0; z-index: 3;
    border-left: 9px solid transparent; border-right: 9px solid transparent;
    border-top: 16px solid var(--ink);
}

/* 再转一次 */
.ops { display: flex; margin-top: var(--sp-5); }
.btn-ghost {
    width: 100%; background: var(--paper); border: 1px solid var(--line); color: var(--ink-3);
    border-radius: var(--radius-sm); font-size: var(--text-sm); font-weight: 600; padding: var(--sp-3) var(--sp-4); cursor: pointer;
    font-family: inherit; transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.btn-ghost:hover:not(:disabled) { background: #FBF3DC; color: var(--brand-dark); }
.btn-ghost:disabled { opacity: .6; cursor: default; }
/* 候选管理按钮：与「再转一次」并排 */
.ops .mgr-btn { flex: 1; margin-right: var(--sp-3); }
.ops .btn-ghost:nth-child(2) { flex: 1; }

/* ===== 候选管理弹窗：上下单列排布（当前候选 → 收藏夹），内容区可滚、滚动条隐藏 ===== */
.mgr-mask {
    position: fixed; inset: 0; z-index: 300; /* 高于 tabbar(200) */
    background: rgba(58, 46, 26, .45);
    display: flex; align-items: center; justify-content: center;
    padding: var(--sp-5);
    animation: fade-in var(--dur-base) var(--ease-out);
}
.mgr-panel {
    width: min(600px, 100%);
    max-height: min(86vh, 760px);
    overflow-y: auto;
    background: var(--page); border-radius: var(--radius-24);
    padding: var(--sp-5) var(--sp-5) var(--sp-6);
    box-shadow: 0 24px 70px rgba(58, 46, 26, .28);
    animation: mac-pop var(--dur-base) var(--ease-soft);
    /* 内容区滚动，滚动条隐藏 */
    scrollbar-width: none;
    -ms-overflow-style: none;
}
.mgr-panel::-webkit-scrollbar { display: none; }
.sp-head { display: flex; align-items: flex-start; margin-bottom: var(--sp-hair); }
.sp-title b { font-size: var(--text-base); }
.sp-title p { margin: var(--sp-1) 0 0; font-size: var(--text-xs); font-weight: 400; color: var(--ink-2); }
.sp-close {
    margin-left: auto; width: 30px; height: 30px; border-radius: var(--radius-circle);
    background: var(--paper); box-shadow: var(--shadow-soft);
    display: flex; align-items: center; justify-content: center;
    color: var(--ink-2); cursor: pointer;
}
/* 弹窗内上下单列：当前候选在上，收藏夹在下 */
.mgr-cols { display: flex; flex-direction: column; gap: var(--sp-hair); }
.mgr-col { min-width: 0; }
.sp-sec { font-size: var(--text-sm); font-weight: 800; margin: var(--sp-4) 0 var(--sp-3); display: flex; align-items: center; gap: var(--sp-2); }
.sp-sec span { font-size: var(--text-xs); font-weight: 400; color: var(--ink-2); }
/* 「推荐」按钮：日榜前 20 随机 8 个 */
.rec-btn {
    margin-left: auto; height: var(--control-height-sm); padding: 0 var(--sp-4);
    border: none; border-radius: var(--radius-pill);
    background: var(--brand); color: var(--paper);
    font-size: var(--text-xs); font-weight: 700; font-family: inherit;
    cursor: pointer; transition: background var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.rec-btn:hover:not(:disabled) { background: var(--brand-dark); }
.rec-btn:disabled { opacity: .6; cursor: default; }
/* 候选网格 */
.face-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--sp-4) var(--sp-2); }
/* 候选与收藏卡片均可点进详情 */
.face-grid .sg { flex: none; cursor: pointer; }
.fav-grid .sg { cursor: pointer; }
.face-grid .sg.on .sg-img { border-color: var(--brand); background: var(--brand-light); }
.sg { position: relative; text-align: center; }
.sg-img {
    width: 72px; height: 72px; margin: 0 auto;
    border-radius: var(--radius-16); border: 1.5px solid var(--line); background: var(--paper);
    overflow: hidden; transition: border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
    display: flex; align-items: center; justify-content: center;
}
.sg:hover .sg-img { border-color: var(--brand); background: var(--brand-light); }
.sg-img img { width: 100%; height: 100%; object-fit: contain; }
.sg-ph { font-size: var(--text-xl); font-weight: 800; color: var(--ink-3); }
.sg .nm { font-size: var(--text-xs); font-weight: 600; margin-top: var(--sp-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg .tg { font-size: var(--text-xs); color: var(--ink-2); }
/* 候选右上删除小叉 */
.sg-del {
    position: absolute; top: -5px; right: 4px; z-index: 1;
    width: 17px; height: 17px; border-radius: var(--radius-circle);
    background: var(--ink); color: var(--paper);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; box-shadow: 0 1px 4px rgba(58, 46, 26, .3);
}
/* 收藏右上角加入钮：未加入品牌色 ＋，已在转盘为浅金 ✓ */
.sg-add {
    position: absolute; top: -5px; right: 4px; z-index: 1;
    width: 17px; height: 17px; border-radius: var(--radius-circle);
    background: var(--brand); color: var(--paper);
    font-size: var(--text-xs); line-height: 1; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; box-shadow: 0 1px 4px rgba(58, 46, 26, .3);
    transition: background var(--dur-fast) var(--ease-out);
}
.sg-add:hover { background: var(--brand-dark); }
.sg-add.done { background: var(--brand-light); color: var(--brand-dark); border: 1px solid var(--brand); }
.fav-empty { text-align: center; font-size: var(--text-xs); color: var(--ink-3); padding: var(--sp-5) 0 var(--sp-2); }
/* 窄屏：弹窗收边、卡片略收；上下单列结构不变 */
@media (max-width: 640px) {
    .mgr-panel { padding: var(--sp-5) var(--sp-4) var(--sp-5); border-radius: var(--radius-16); }
    .sg-img { width: 64px; height: 64px; }
    .face-grid { gap: var(--sp-3) var(--sp-2); }
}

/* 淡色备注 */
.compliance-note { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin: var(--sp-6) 0 var(--sp-2); line-height: var(--leading-xs); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 整页限宽 720 居中 */
    .wheel-page { max-width: 720px; }
    /* 转盘整体放大（314 → 约 364）：分区标签为脚本内联像素定位，
       直接改宽高会错位，故用等比 scale；origin 顶部居中向下扩展 */
    .wheelwrap { transform: scale(1.16); transform-origin: top center; margin-top: var(--sp-5); }
    /* 补偿 scale 溢出的约 50px 高度，避免压住「再转一次」按钮 */
    .ops { margin-top: var(--space-72); justify-content: center; }
    /* 再转按钮桌面限宽居中，避免 720 宽下通栏过长 */
    .btn-ghost { width: auto; min-width: 260px; padding: var(--sp-3) var(--sp-6); }
}
</style>
