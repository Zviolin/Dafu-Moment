<template>
  <!-- 动态媒体轮播：图片 + 手账图统一按顺序展示，小红书式左右滑动 -->
  <div
    class="ms"
    :class="{ max: sizeMode === 'max', rounded, 'fixed-h': coverHeight > 0 }"
    :style="{ '--media-ratio': ratio, '--media-h': box_height ? box_height + 'px' : null, '--cover-h': coverHeight ? coverHeight + 'px' : null }"
    role="group" aria-roledescription="carousel" aria-label="动态图片"
    @pointerdown="on_down" @pointermove="on_move" @click="on_click"
  >
    <div ref="track_ref" class="ms-track" @scroll="on_scroll">
      <div v-for="(m, i) in list" :key="i" class="ms-item">
        <journal-mini
          v-if="m.kind === 'journal'"
          :journal="m.journal" mode="image" :title="m.name" :show-caption="false"
        />
        <img v-else :src="img_url(m.key)" alt="动态配图" loading="lazy" />
      </div>
    </div>
    <!-- 桌面端左右切换按钮；移动端仍以手势滑动为主 -->
    <button v-if="showNav && list.length > 1" class="ms-nav left" :disabled="!can_left" aria-label="上一张" @click.stop="scroll_by(-1)">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    <button v-if="showNav && list.length > 1" class="ms-nav right" :disabled="!can_right" aria-label="下一张" @click.stop="scroll_by(1)">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg>
    </button>
    <span v-if="list.length > 1" class="ms-count">{{ active + 1 }}/{{ list.length }}</span>
    <div v-if="list.length > 1" class="ms-dots" aria-hidden="true">
      <i v-for="(m, i) in list" :key="i" :class="{ on: i === active }"></i>
    </div>
  </div>
</template>

<script setup>
/**
 * 动态媒体轮播（图片 + 手账图）
 * - 横向 scroll-snap，左右滑动切换；底部指示点 + 右上角计数
 * - 点击（未拖动）时 emit('open')，由父级决定进动态详情
 * - 手账项直接按画布渲染成图片，与普通图片同尺寸
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import JournalMini from './journal-mini.vue';

const props = defineProps({
    media: { type: Array, default: () => [] },
    // 是否显示左右切换按钮（社区卡片不需要）
    showNav: { type: Boolean, default: true },
    // 尺寸模式：cover=按封面比例；max=取所有图中最大的展示尺寸（详情页）
    sizeMode: { type: String, default: 'cover' },
    // 是否加圆润外框（详情页使用）
    rounded: { type: Boolean, default: false },
    // 固定封面比例为 3:4（社区瀑布流用）：开启后不按图片原始比例变高，
    // 每张卡封面高度一致，配合等高卡片让两列列底齐平。图片走 object-fit:cover 裁剪，不失真。
    fixedRatio: { type: Boolean, default: false },
    // 固定封面高度（px）：等高网格卡片用，图片 object-fit:cover 裁切填满，不随原图比例变高
    coverHeight: { type: Number, default: 0 },
});
const emit = defineEmits(['open']);

const list = computed(() => (Array.isArray(props.media) ? props.media : []));
const active = ref(0);
const ratio = ref('3 / 4');
const track_ref = ref(null);
const box_w = ref(0);
const max_hw = ref(4 / 3); // 所有图片中最大的 高/宽 比
const ratios = new Map();
let ro = null;

/**
 * 详情页容器高度：按所有图片中最大的比例计算，并限制在视口 65%
 */
const box_height = computed(() => {
    if (props.sizeMode !== 'max' || !box_w.value) return 0;
    const hw = Math.min(Math.max(max_hw.value, 0.6), 1.6);
    const cap = Math.max(320, (typeof window !== 'undefined' ? window.innerHeight : 800) * 0.65);
    return Math.round(Math.min(box_w.value * hw, cap));
});

/**
 * 预加载所有媒体比例，取最大值作为容器比例（切换时高度不跳动）
 */
function load_ratios() {
    ratios.clear();
    let max = 4 / 3;
    for (const m of list.value) {
        if (m.kind === 'journal') continue;
        const img = new Image();
        img.onload = () => {
            const w = Number(img.naturalWidth) || 0;
            const h = Number(img.naturalHeight) || 0;
            if (!w || !h) return;
            ratios.set(m.key, h / w);
            max = 4 / 3;
            for (const x of list.value) {
                if (x.kind === 'journal') { max = Math.max(max, 4 / 3); continue; }
                if (ratios.has(x.key)) max = Math.max(max, ratios.get(x.key));
            }
            max_hw.value = max;
        };
        img.src = img_url(m.key);
    }
}

watch(list, () => {
    load_ratios();
}, { immediate: true });
const can_left = ref(false);
const can_right = ref(false);
let start_x = 0;
let start_y = 0;
let moved = false;

/**
 * 按封面（第一张）计算卡片宽高比：手账固定 3:4，图片读取原始比例
 * 限制在 0.62~1.65，避免超长图把卡片撑得过高
 */
function compute_ratio() {
    // 固定比例模式：社区等高卡片用，封面恒定 3:4，不按图片原始比例变高
    if (props.fixedRatio) { ratio.value = '3 / 4'; return; }
    const first = list.value[0];
    if (!first) { ratio.value = '3 / 4'; return; }
    if (first.kind === 'journal') { ratio.value = '3 / 4'; return; }
    const img = new Image();
    img.onload = () => {
        const w = Number(img.naturalWidth) || 0;
        const h = Number(img.naturalHeight) || 0;
        if (!w || !h) return;
        const r = Math.max(0.62, Math.min(w / h, 1.65));
        ratio.value = String(r);
    };
    img.src = img_url(first.key);
}

watch(list, compute_ratio, { immediate: true });

/**
 * 同步左右切换按钮可用状态
 */
function update_nav() {
    const el = track_ref.value;
    if (!el) { can_left.value = false; can_right.value = false; return; }
    can_left.value = el.scrollLeft > 2;
    can_right.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
}

/**
 * 左右切换一张（桌面按钮）
 * @param {number} dir -1 左 / 1 右
 */
function scroll_by(dir) {
    const el = track_ref.value;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth, behavior: 'smooth' });
}

onMounted(() => {
    nextTick(() => {
        update_nav();
        if (track_ref.value) {
            box_w.value = track_ref.value.clientWidth || 0;
            if (typeof ResizeObserver !== 'undefined') {
                ro = new ResizeObserver((entries) => {
                    const w = entries[0]?.contentRect?.width || 0;
                    if (w > 0) box_w.value = w;
                });
                ro.observe(track_ref.value);
            }
        }
    });
    window.addEventListener('resize', update_nav);
});

onBeforeUnmount(() => {
    window.removeEventListener('resize', update_nav);
    if (ro) { ro.disconnect(); ro = null; }
});

/**
 * 图片地址归一：对象键补 /img/ 前缀
 * @param {string} k
 * @returns {string}
 */
function img_url(k) {
    const s = String(k || '');
    if (!s) return '';
    return /^(https?:|blob:|\/)/.test(s) ? s : `/img/${s}`;
}

/**
 * 记录按下位置，用于区分点击与滑动
 * @param {PointerEvent} e
 */
function on_down(e) {
    start_x = e.clientX;
    start_y = e.clientY;
    moved = false;
}

/**
 * 指针移动超过阈值视为滑动，不触发卡片跳转
 * @param {PointerEvent} e
 */
function on_move(e) {
    if (Math.abs(e.clientX - start_x) > 8 || Math.abs(e.clientY - start_y) > 8) moved = true;
}

/**
 * 未拖动时点击 → 打开动态详情
 */
function on_click() {
    if (!moved) emit('open');
}

/**
 * 滚动时更新当前页码
 * @param {Event} e
 */
function on_scroll(e) {
    const el = e.target;
    if (!el || !el.clientWidth) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== active.value) active.value = Math.max(0, Math.min(next, list.value.length - 1));
    update_nav();
}
</script>

<style scoped>
.ms { position: relative; width: 100%; }
.ms-track {
    display: flex;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
}
.ms-track::-webkit-scrollbar { display: none; }
.ms-item {
    flex: 0 0 100%;
    scroll-snap-align: start;
    /* 高度按封面图原始比例响应，卡片之间可以不同 */
    aspect-ratio: var(--media-ratio, 3 / 4);
    overflow: hidden;
    background: #F4EDE0;
    display: flex;
    align-items: center;
    justify-content: center;
}
.ms-item img { display: block; width: 100%; height: 100%; object-fit: cover; }
/* 手账项按 3:4 适配高度，居中显示 */
.ms-item :deep(.jm) { height: 100%; width: auto; aspect-ratio: 3 / 4; }
.ms-item :deep(.jm-stage) { border: 0; border-radius: 0; height: 100%; padding-top: 0; }

/* 详情页：容器取所有图中最大尺寸，切换不跳动；图片完整显示 */
.ms.max .ms-item { height: var(--media-h); aspect-ratio: auto; }
.ms.max .ms-item img { object-fit: contain; }

/* 等高网格卡片：封面固定高度，图片裁切填满，所有卡片封面一样大 */
.ms.fixed-h .ms-item { aspect-ratio: auto; height: var(--cover-h); }
.ms.fixed-h .ms-item img { object-fit: cover; }

/* 详情页圆润外框：更大圆角、与页面背景区分更明显的底色、外投影 */
.ms.rounded {
    border-radius: var(--radius-24);
    overflow: hidden;
    border: 1px solid rgba(138, 106, 58, .18);
    background: #E7DAC2;
    box-shadow: 0 16px 40px rgba(58, 46, 26, .20);
}

/* 桌面左右切换按钮：首张隐藏左键、末张隐藏右键 */
.ms-nav {
    position: absolute; top: 50%; transform: translateY(-50%);
    width: 28px; height: 28px; border-radius: var(--radius-circle);
    border: 0; background: rgba(255, 253, 245, .94); color: var(--ink);
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 8px rgba(58, 46, 26, .18);
    cursor: pointer; z-index: 2;
    transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.ms-nav:hover:not(:disabled) { transform: translateY(-50%) scale(1.06); }
.ms-nav.left { left: 8px; }
.ms-nav.right { right: 8px; }
.ms-nav:disabled { opacity: 0; pointer-events: none; }
.ms-count {
    position: absolute; top: 8px; right: 8px;
    background: rgba(0, 0, 0, .48); color: var(--paper);
    border-radius: var(--radius-12); padding: var(--sp-hair) var(--sp-2);
    font-size: var(--text-xs); font-weight: 600;
}
.ms-dots {
    position: absolute; left: 0; right: 0; bottom: 8px;
    display: flex; justify-content: center; gap: var(--sp-1);
    pointer-events: none;
}
.ms-dots i {
    width: 5px; height: 5px; border-radius: var(--radius-circle);
    background: rgba(255, 253, 245, .55);
    transition: background var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.ms-dots i.on { background: var(--paper); transform: scale(1.25); }

/* 移动端箭头缩小，仍可点击；滑动手势同样可用 */
@media (max-width: 768px) {
    .ms-nav { width: 26px; height: 26px; opacity: .92; }
    .ms-nav.left { left: 6px; }
    .ms-nav.right { right: 6px; }
}
</style>
