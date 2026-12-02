<template>
    <!-- 全局悬浮 AI 助手快捷入口：小包子形象，默认右下角，可拖动（除底部导航栏外任意区域） -->
    <div
        ref="root"
        class="ai-float"
        :class="{ dragging: is_dragging }"
        :style="pos_style"
        @pointerdown.prevent="on_down"
        @pointerup="on_up"
        @pointercancel="on_up"
        @click="on_click"
        role="button"
        aria-label="打开 AI 助手"
        title="AI 助手"
    >
        <!-- 跟随福宝当前形象：已登录时由 App 传入装扮/初始形象图，未登录回默认包子素材 -->
        <img class="bun" :src="bun_src" alt="" draggable="false" @error="on_bun_error" />
        <!-- 悬停提示 -->
        <span class="ai-float-label">AI 助手</span>
    </div>
</template>

<script setup>
/**
 * 全局悬浮 AI 助手入口
 * - 固定定位，默认右下角（桌面/移动一致），与底部导航栏保持 12px 间隙
 * - 可拖动（pointer 事件，区分点击与拖动）；除底部导航栏外，其他区域都可以摆放
 * - 点击跳转 /ai；位置写入 localStorage，刷新/换页后保留
 */
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter, useRoute } from 'vue-router';

/**
 * 满屏页（底部有抽屉）时给按钮留出的空间。
 * @prop {number} avoidBottom - 兜底：底部被占的高度占视口高度的比例
 * @prop {number} avoidBottomPx - 兜底里再额外扣掉的像素（底部 tabbar）
 * @prop {string} look_src - 福宝当前形象图（装扮/base），空则用默认包子素材
 */const props = defineProps({
    avoidBottom: { type: Number, default: 0 },
    avoidBottomPx: { type: Number, default: 0 },
    look_src: { type: String, default: '' },
});

const BUN_FALLBACK = '/assets/icons/ai-float-bun.png';
const bun_src = computed(() => props.look_src || BUN_FALLBACK);

/** 形象图加载失败（装扮文件缺失等）时回退默认包子，避免悬浮入口裂图 */
function on_bun_error(e) {
    const img = e.target;
    if (img && img.getAttribute('src') !== BUN_FALLBACK) img.src = BUN_FALLBACK;
}

const router = useRouter();
const root = ref(null);

// 当前位置（x=左边缘像素，y=包子中心垂直坐标）
const pos = reactive({ x: 4, y: 0 });
// 拖动状态
const is_dragging = ref(false);
// 区分点击与拖动：拖动总位移阈值
const DRAG_THRESHOLD = 5;
let start = { px: 0, py: 0, x: 0, y: 0 };
let moved = 0;

// v3：默认落点改为右下角（桌面/移动一致），换默认值后重置旧存档，否则老位置会盖住新默认
const STORE_KEY = 'fk_ai_float_pos_v3';

const pos_style = computed(() => ({
    left: pos.x + 'px',
    top: pos.y + 'px',
    transform: 'translateY(-50%)',
}));

/**
 * 可用的下边界：
 * - 只避开底部 tabbar（用户要求：除底部导航栏外，其他区域都可以移动/摆放）
 * - 地图页不再被底部抽屉顶边限制，可以拖到抽屉上方任意位置
 */
function bottom_limit() {
    const vh = window.innerHeight;
    let limit = vh * (1 - Math.min(Math.max(props.avoidBottom, 0), 0.9)) - props.avoidBottomPx;
    const tabbar = document.querySelector('.tabbar');
    if (tabbar) {
        const r = tabbar.getBoundingClientRect();
        if (r.height > 0 && r.top > 0) limit = Math.min(limit, r.top);
    }
    return limit;
}

/** 把位置限制在可视区内（有抽屉的页面下边界上移） */
function clamp() {
    const w = root.value?.offsetWidth || 58;
    const h = root.value?.offsetHeight || 58;
    const max_x = window.innerWidth - w;
    const min_y = h / 2;
    const max_y = Math.max(min_y, bottom_limit() - h / 2 - 12);
    pos.x = Math.min(Math.max(pos.x, 0), Math.max(0, max_x));
    pos.y = Math.min(Math.max(pos.y, min_y), max_y);
}

/** 用户有没有自己拖过；拖过才照他放的位置，没拖过就按每页的默认位置摆 */
let user_moved = false;

/**
 * 响应式默认落点：桌面与移动端一致贴右下角，且和底部 tabbar 留 12px 间隙
 * - 桌面：右 24 / 底 24
 * - 小屏：右 12，底边停在 tabbar 上沿再退 12px，避免重叠
 */
function apply_default_position() {
    const w = root.value?.offsetWidth || 58;
    const h = root.value?.offsetHeight || 58;
    const gap = 12;
    if (window.innerWidth <= 768) {
        pos.x = Math.max(0, window.innerWidth - w - 12);
        pos.y = Math.max(h / 2 + 8, bottom_limit() - h / 2 - gap);
    } else {
        pos.x = Math.max(0, window.innerWidth - w - 24);
        // 底部 tabbar 之上再退 gap；没有 tabbar 时用 24px 常规边距
        pos.y = Math.max(h / 2 + 8, Math.min(window.innerHeight - h / 2 - 24, bottom_limit() - h / 2 - gap));
    }
}

function save() {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ x: pos.x, y: pos.y, u: 1 }));
    } catch { /* 隐私模式等忽略 */ }
}

function restore() {
    try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
            const v = JSON.parse(raw);
            if (typeof v.x === 'number' && typeof v.y === 'number') {
                pos.x = v.x;
                pos.y = v.y;
                user_moved = !!v.u; // 老存档没有 u，当作没拖过，回默认居中
            }
        }
    } catch { /* 坏数据忽略，回落默认 */ }
    if (!user_moved) apply_default_position();
}

function on_down(e) {
    is_dragging.value = true;
    moved = 0;
    start.px = e.clientX;
    start.py = e.clientY;
    start.x = pos.x;
    start.y = pos.y;
    // 捕获指针，拖动到窗口外也不丢事件
    try { root.value.setPointerCapture(e.pointerId); } catch { /* 某些环境无此 API */ }
    window.addEventListener('pointermove', on_move);
}

function on_move(e) {
    if (!is_dragging.value) return;
    const dx = e.clientX - start.px;
    const dy = e.clientY - start.py;
    moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
    pos.x = start.x + dx;
    pos.y = start.y + dy;
    clamp();
}

function on_up(e) {
    if (!is_dragging.value) return;
    is_dragging.value = false;
    try { root.value.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
    window.removeEventListener('pointermove', on_move);
    if (moved > DRAG_THRESHOLD) user_moved = true; // 真拖过才记住这个位置
    save();
}

/** 点击：仅当几乎没拖动时才算点击（避免拖完误触跳转） */
function on_click() {
    if (moved > DRAG_THRESHOLD) return;
    if (router.currentRoute.value.path === '/ai') return; // 已在 AI 页不重复跳
    block_click_through();
    router.push('/ai');
}

/**
 * 防双击穿透：第一次点击会立刻跳 /ai，悬浮按钮随即隐藏；
 * 若用户快速点第二下，落点会穿到新页面同位置的元素（如首页菜品卡）。
 * 跳转前在按钮原位置铺一层 500ms 的透明挡板，吞掉这段窗口内的第二次点击。
 */
let click_shield = null;
let shield_timer = null;

function remove_click_shield() {
    if (shield_timer) { clearTimeout(shield_timer); shield_timer = null; }
    if (click_shield) { click_shield.remove(); click_shield = null; }
}

function block_click_through() {
    const el = root.value;
    if (!el) return;
    const r = el.getBoundingClientRect();
    remove_click_shield();
    click_shield = document.createElement('div');
    click_shield.className = 'ai-float-click-shield';
    click_shield.setAttribute('aria-hidden', 'true');
    click_shield.style.cssText = [
        'position:fixed',
        `left:${r.left}px`,
        `top:${r.top}px`,
        `width:${r.width}px`,
        `height:${r.height}px`,
        'z-index:9500',
        'background:transparent',
        'pointer-events:auto',
    ].join(';');
    document.body.appendChild(click_shield);
    shield_timer = setTimeout(remove_click_shield, 500);
}

function on_resize() {
    if (!user_moved) apply_default_position();
    clamp();
}

let timers = [];
/**
 * 延迟再收一次位置：底部 tabbar 是固定元素，但地图页/社区页的内容与抽屉是懒加载的，
 * 挂载瞬间页面布局还没稳定，只能等渲染完再算。
 * 没拖过的用户每次都回默认落点，拖过的只做边界收拢（只受底部 tabbar 限制）。
 */
function schedule_clamp() {
    const run = () => {
        if (!user_moved) apply_default_position();
        clamp();
    };
    run();
    timers.forEach(clearTimeout);
    timers = [160, 500, 1000].map((ms) => setTimeout(run, ms));
}

onMounted(() => {
    restore();
    schedule_clamp();
    window.addEventListener('resize', on_resize);
});

// 页面切换：目标页可能带底部固定元素（tabbar），等它挂载后重新收一次
const route = useRoute();
watch(
    () => route.fullPath,
    () => schedule_clamp()
);

onBeforeUnmount(() => {
    timers.forEach(clearTimeout);
    // 注意：不能在这里移除挡板——点击后组件会随路由切到 /ai 立即卸载，
    // 挡板必须活过双击窗口，由自己的 500ms 定时器清理。
    window.removeEventListener('pointermove', on_move);
    window.removeEventListener('resize', on_resize);
});
</script>

<style scoped>
.ai-float {
    position: fixed;
    z-index: 9000;
    width: 58px;
    height: 58px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    touch-action: none;          /* 触摸拖动不触发页面滚动 */
    user-select: none;
    -webkit-user-select: none;
    /* 无底托：透明底包子直接悬浮 */
    background: transparent;
    border: none;
}
.ai-float:active { cursor: grabbing; }
/* 拖动中关掉过渡，避免跟手延迟 */
.ai-float.dragging {
    transition: none;
    cursor: grabbing;
}
.bun {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none; /* 让指针事件落在容器上，拖动判定更稳 */
    filter: drop-shadow(0 4px 10px rgba(140, 110, 60, 0.35));
    transition: filter var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.ai-float:hover .bun {
    filter: drop-shadow(0 6px 14px rgba(201, 138, 30, 0.5));
    transform: scale(1.08);
}
/* 悬停提示：包子正下方淡签 */
.ai-float-label {
    position: absolute;
    left: 50%;
    top: calc(100% + 4px);
    transform: translateX(-50%) scale(0.9);
    transform-origin: top center;
    white-space: nowrap;
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    font-size: var(--text-xs);
    font-weight: 600;
    padding: var(--sp-1) var(--sp-3);
    opacity: 0;
    pointer-events: none;
    box-shadow: var(--shadow-soft);
    transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.ai-float:hover .ai-float-label {
    opacity: 1;
    transform: translateX(-50%) scale(1);
}
</style>
