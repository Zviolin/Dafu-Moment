<template>
    <!-- 二级筛选弹窗（对齐美团：左侧分类竖栏 + 右侧胶囊多选 + 底部重置 / 完成）
         统一为遮罩图层 + 底部上弹的弹窗（移动端铺满宽度，桌面端居中限宽） -->
    <div class="fp-mask" @click.self="$emit('close')">
        <section class="fp" role="dialog" aria-modal="true" aria-label="筛选">
            <span class="fp-handle" aria-hidden="true"></span>
            <div class="fp-head">
                <b>筛选</b>
                <button class="fp-x" aria-label="关闭" @click="$emit('close')">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
                </button>
            </div>

            <div class="fp-body">
                <!-- 左：分类竖栏；已选中的分类右侧显示小圆点 -->
                <nav class="fp-nav">
                    <button
                        v-for="(g, i) in groups" :key="g.key"
                        class="fp-nav-item" :class="{ on: i === active, picked: g.picked }"
                        @click="active = i"
                    >{{ g.label }}</button>
                </nav>

                <!-- 右：当前分类的胶囊选项 -->
                <div class="fp-main">
                    <div v-for="(g, i) in groups" v-show="i === active" :key="g.key" class="fp-group">
                        <div class="fp-title">{{ g.title || g.label }}</div>

                        <!-- 双端滚轮（区间型分组，如人均价格）：输入框 ↔ 滑块双向联动 -->
                        <div v-if="g.type === 'range'" class="fp-range">
                            <!-- 常驻档位（后台配置）：一键选常用区间，滑块与输入同步 -->
                            <div v-if="g.presets && g.presets.length" class="fp-opts range-presets">
                                <button
                                    v-for="p in g.presets" :key="`${g.key}-preset-${p.label}`"
                                    class="fp-opt" :class="{ on: preset_on(g, p) }"
                                    @click="apply_preset(g, p)"
                                >{{ p.label }}</button>
                            </div>

                            <div class="range-vals">
                                <label class="range-field">
                                    <span>最低</span>
                                    <input
                                        type="number" inputmode="decimal"
                                        :min="g.min" :max="g.max" :step="g.step || 1"
                                        v-model.number="ranges[g.key].lo"
                                        @change="commit_range(g)"
                                    >
                                    <i>{{ g.unit || '元' }}</i>
                                </label>
                                <span class="range-dash">—</span>
                                <label class="range-field">
                                    <span>最高</span>
                                    <input
                                        type="number" inputmode="decimal"
                                        :min="g.min" :max="g.max" :step="g.step || 1"
                                        v-model.number="ranges[g.key].hi"
                                        @change="commit_range(g)"
                                    >
                                    <i>{{ g.unit || '元' }}</i>
                                </label>
                            </div>
                            <div class="range-track">
                                <div class="range-fill" :style="fill_style(g)"></div>
                                <input
                                    class="range-input" type="range"
                                    :min="g.min" :max="g.max" :step="g.step || 1"
                                    :value="ranges[g.key].lo" aria-label="最低值"
                                    @input="on_slide(g, 'lo', $event)" @change="commit_range(g)"
                                >
                                <input
                                    class="range-input" type="range"
                                    :min="g.min" :max="g.max" :step="g.step || 1"
                                    :value="ranges[g.key].hi" aria-label="最高值"
                                    @input="on_slide(g, 'hi', $event)" @change="commit_range(g)"
                                >
                            </div>
                            <div class="range-labels">
                                <span>{{ g.min }}{{ g.unit || '' }}</span>
                                <span>{{ g.max }}{{ g.unit || '' }}</span>
                            </div>
                        </div>

                        <!-- 普通胶囊多选 / 单选 -->
                        <div v-else class="fp-opts">
                            <button
                                v-for="(o, oi) in g.options" :key="`${g.key}-${oi}`"
                                class="fp-opt" :class="{ on: o.on }"
                                @click="$emit('pick', g.key, o.value)"
                            >{{ o.label }}</button>
                        </div>
                        <p v-if="g.hint" class="fp-hint">{{ g.hint }}</p>
                    </div>
                    <p v-if="note" class="fp-note">{{ note }}</p>
                </div>
            </div>

            <div class="fp-foot">
                <button class="fp-reset" @click="$emit('reset')">重置</button>
                <button class="fp-done" @click="$emit('close')">完成</button>
            </div>
        </section>
    </div>
</template>

<script setup>
/**
 * 通用二级筛选弹窗（搜索结果页 / 点位页共用）
 * - 纯展示组件：选中态由父级通过 groups[].options[].on 传入，点选只上报 pick(key, value)
 * - 左侧分类可带 picked 标记（该分类有已选条件时显示小圆点）
 * - 重置 / 完成分别上报 reset / close，具体行为由父级决定
 * - 弹窗打开时锁定页面滚动，Esc 关闭，点遮罩关闭
 */
import { ref, reactive, watch, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
    /** [{ key, label, title?, picked?, hint?, options: [{ value, label, on }] }]
     *  区间分组：{ key, label, type:'range', min, max, step?, unit?, lo, hi } */
    groups: { type: Array, default: () => [] },
    /** 面板底部的说明文案（可选） */
    note: { type: String, default: '' },
});
const emit = defineEmits(['pick', 'range', 'reset', 'close']);

// 当前停留的左侧分类（打开时固定从第一项进入）
const active = ref(0);

/* ===== 区间分组（双端滚轮）：本地状态与父级 lo/hi 同步 ===== */
const ranges = reactive({});

/** 数值收敛到分组区间内（按 step 精度取整，评分支持 0.1 分步进） */
function clamp_num(v, g) {
    const min = Number(g.min ?? 0);
    const max = Number(g.max ?? 100);
    const step = Number(g.step || 1) || 1;
    const decimals = (String(step).split('.')[1] || '').length;
    let n = Number(v);
    if (!Number.isFinite(n)) n = min;
    n = Math.round(n / step) * step;
    n = Math.min(max, Math.max(min, n));
    return Number(n.toFixed(decimals));
}

/** 用父级传入的 lo/hi 初始化 / 同步本地区间状态 */
function sync_ranges(list) {
    (list || []).forEach((g) => {
        if (g.type !== 'range') return;
        const lo = clamp_num(g.lo ?? g.min ?? 0, g);
        const hi = clamp_num(g.hi ?? g.max ?? 100, g);
        const cur = ranges[g.key];
        if (!cur) ranges[g.key] = { lo, hi };
        else { cur.lo = lo; cur.hi = hi; }
    });
}
watch(() => props.groups, (list) => sync_ranges(list), { immediate: true });

/** 常驻档位 → 区间上下限（空值回落到分组边界） */
function preset_bounds(g, p) {
    const lo = clamp_num(p.lo ?? g.min ?? 0, g);
    const hi = clamp_num(p.hi ?? g.max ?? 100, g);
    return lo <= hi ? [lo, hi] : [hi, lo];
}

/** 当前区间是否正好落在某个常驻档位上 */
function preset_on(g, p) {
    const s = ranges[g.key];
    if (!s) return false;
    const [lo, hi] = preset_bounds(g, p);
    return s.lo === lo && s.hi === hi;
}

/** 点常驻档位：同步本地滑块并上报区间 */
function apply_preset(g, p) {
    const [lo, hi] = preset_bounds(g, p);
    if (!ranges[g.key]) ranges[g.key] = { lo, hi };
    else { ranges[g.key].lo = lo; ranges[g.key].hi = hi; }
    emit('range', g.key, lo, hi);
}

/** 滑块拖动（只改本地，松手 change 时才上报，避免每移动一次都请求） */
function on_slide(g, which, e) {
    const s = ranges[g.key];
    const v = clamp_num(e.target.value, g);
    if (which === 'lo') s.lo = Math.min(v, s.hi);
    else s.hi = Math.max(v, s.lo);
    e.target.value = which === 'lo' ? s.lo : s.hi;
}

/** 提交区间：收敛数值、保证 lo ≤ hi，并上报 range(key, lo, hi) */
function commit_range(g) {
    const s = ranges[g.key];
    s.lo = clamp_num(s.lo, g);
    s.hi = clamp_num(s.hi, g);
    if (s.lo > s.hi) [s.lo, s.hi] = [s.hi, s.lo];
    emit('range', g.key, s.lo, s.hi);
}

/** 轨道高亮段位置 */
function fill_style(g) {
    const s = ranges[g.key] || { lo: g.min, hi: g.max };
    const min = Number(g.min ?? 0);
    const max = Number(g.max ?? 100);
    const span = max - min || 1;
    const a = ((s.lo - min) / span) * 100;
    const b = ((s.hi - min) / span) * 100;
    return { left: `${a}%`, width: `${Math.max(0, b - a)}%` };
}

// 弹窗期间锁定 body 滚动，关闭后恢复原值
let prev_overflow = '';
function on_key(e) {
    if (e.key === 'Escape') emit('close');
}
onMounted(() => {
    prev_overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', on_key);
});
onBeforeUnmount(() => {
    document.body.style.overflow = prev_overflow;
    window.removeEventListener('keydown', on_key);
});
</script>

<style scoped>
/* ===== 遮罩 + 底部上弹弹窗（全断点统一） ===== */
.fp-mask {
    position: fixed;
    inset: 0;
    z-index: 320;
    background: rgba(58, 46, 26, .38);
    backdrop-filter: blur(2px);
    -webkit-backdrop-filter: blur(2px);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    animation: fade-in var(--dur-fast) var(--ease-out);
}
.fp {
    position: relative;
    width: 100%;
    max-width: 560px;
    /* 固定高度：切换分类时弹窗不抖动，内容多则内部滚动 */
    height: 560px;
    max-height: 82vh;
    background: #FFFDF9;
    border-radius: var(--radius-24) var(--radius-24) 0 0;
    box-shadow: 0 -10px 40px rgba(120, 92, 44, .22);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: sheet-up var(--dur-base) var(--ease-soft);
}

/* ===== 关闭 / 返回过渡：与打开动画对称的遮罩淡出 + 弹窗下滑（父级 transition name="fp-away"） ===== */
.fp-away-leave-active {
    pointer-events: none;
    transition: opacity var(--dur-page) var(--ease-out);
}
.fp-away-leave-to { opacity: 0; }
.fp-away-leave-active .fp {
    transition: transform var(--dur-page) cubic-bezier(.4, 0, .7, 1);
    transform: translateY(100%);
}
.fp-handle {
    position: absolute;
    top: 7px; left: 50%;
    transform: translateX(-50%);
    width: 34px; height: 4px;
    border-radius: var(--radius-2);
    background: #E4D9C4;
}
.fp-head {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--sp-5) var(--sp-5) var(--sp-3);
}
.fp-head b { font-size: var(--text-base); color: var(--ink); letter-spacing: .3px; }
.fp-x {
    width: 28px; height: 28px;
    border: 0; border-radius: var(--radius-circle);
    background: #F5EFE2; color: var(--ink-2);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out);
}
.fp-x:hover { background: #EFE6D4; }
.fp-body { flex: 1; min-height: 0; display: flex; border-top: 1px solid #F1E9D9; }
.fp-nav {
    flex-shrink: 0;
    width: 98px;
    padding: var(--sp-2) var(--sp-2);
    overflow-y: auto;
    background: #FAF5E9;
    border-right: 1px solid #F1E9D9;
}
.fp-nav-item {
    position: relative;
    display: block;
    width: 100%;
    margin-bottom: var(--sp-1);
    padding: var(--sp-3) var(--sp-3);
    border: 0;
    border-radius: var(--radius-8);
    background: none;
    text-align: left;
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--ink-3);
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.fp-nav-item:hover { color: var(--ink); }
.fp-nav-item.on {
    background: #FFFDF9;
    color: var(--brand-dark);
    font-weight: 800;
    box-shadow: 0 2px 8px rgba(160, 128, 70, .14);
}
.fp-nav-item.on::before {
    content: '';
    position: absolute;
    left: 5px; top: 50%;
    transform: translateY(-50%);
    width: 3px; height: 13px;
    border-radius: var(--radius-2);
    background: var(--brand);
}
.fp-nav-item.picked::after {
    content: '';
    display: inline-block;
    width: 5px; height: 5px;
    margin-left: var(--sp-2);
    vertical-align: 3px;
    border-radius: var(--radius-circle);
    background: var(--brand);
}
.fp-main {
    flex: 1; min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    padding: var(--sp-4) var(--sp-5) var(--sp-4);
    scrollbar-width: thin;
    scrollbar-color: #E3D8C1 transparent;
}
.fp-main::-webkit-scrollbar { width: 4px; }
.fp-main::-webkit-scrollbar-thumb { border-radius: var(--radius-4); background: #E3D8C1; }
.fp-group { flex: 1 0 auto; }
.fp-title { margin-bottom: var(--sp-3); font-size: var(--text-sm); font-weight: 800; color: var(--ink); }
.fp-opts { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
/* 区间分组上方的常驻档位胶囊与下方输入框留出间距 */
.range-presets { margin-bottom: var(--sp-5); }
.fp-opt {
    min-width: 76px;
    height: 36px;
    padding: 0 var(--sp-4);
    border: 1px solid transparent;
    border-radius: var(--radius-12);
    background: #F6F0E3;
    color: var(--ink-2);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.fp-opt:hover { background: #F0E8D7; }
.fp-opt.on {
    background: var(--brand-light);
    border-color: var(--brand);
    color: var(--brand-dark);
    font-weight: 800;
    box-shadow: 0 2px 8px rgba(201, 138, 30, .18);
}

/* ===== 区间分组：最低 / 最高输入 + 双端滚轮 ===== */
.fp-range { padding: var(--sp-hair) var(--sp-hair) 0; }
.range-vals { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-6); }
.range-field {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    height: 42px;
    padding: 0 var(--sp-3);
    border: 1px solid #E7DCC6;
    border-radius: var(--radius-12);
    background: #FFFDF9;
    transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.range-field:focus-within {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px rgba(201, 138, 30, .12);
}
.range-field > span { flex-shrink: 0; font-size: var(--text-xs); color: var(--ink-3); }
.range-field input {
    flex: 1;
    min-width: 0;
    width: 100%;
    border: 0;
    outline: 0;
    background: none;
    font-family: inherit;
    font-size: var(--text-base);
    font-weight: 800;
    color: var(--brand-dark);
    text-align: center;
    -moz-appearance: textfield;
}
.range-field input::-webkit-outer-spin-button,
.range-field input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.range-field i { flex-shrink: 0; font-style: normal; font-size: var(--text-xs); color: var(--ink-3); }
.range-dash { flex-shrink: 0; color: #C9BCA4; font-size: var(--text-sm); }
.range-track { position: relative; height: 28px; margin: 0 var(--sp-3); }
.range-track::before {
    content: '';
    position: absolute;
    left: 0; right: 0; top: 50%;
    transform: translateY(-50%);
    height: 4px;
    border-radius: var(--radius-2);
    background: #EFE6D4;
}
.range-fill {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    height: 4px;
    border-radius: var(--radius-2);
    background: var(--brand);
}
.range-input {
    position: absolute;
    left: 0; top: 0;
    width: 100%; height: 28px;
    margin: 0;
    background: none;
    appearance: none;
    -webkit-appearance: none;
    pointer-events: none; /* 轨道不挡事件，只有滑块可拖 */
    outline: none;
}
.range-input::-webkit-slider-thumb {
    -webkit-appearance: none;
    pointer-events: auto;
    width: 20px; height: 20px;
    border-radius: var(--radius-circle);
    background: #FFFDF9;
    border: 2px solid var(--brand);
    box-shadow: 0 1px 5px rgba(140, 110, 60, .32);
    cursor: grab;
}
.range-input::-webkit-slider-thumb:active { cursor: grabbing; }
.range-input::-moz-range-thumb {
    pointer-events: auto;
    width: 16px; height: 16px;
    border-radius: var(--radius-circle);
    background: #FFFDF9;
    border: 2px solid var(--brand);
    box-shadow: 0 1px 5px rgba(140, 110, 60, .32);
    cursor: grab;
}
.range-labels {
    display: flex;
    justify-content: space-between;
    margin-top: var(--sp-hair);
    font-size: var(--text-xs);
    color: var(--ink-3);
}
.fp-hint, .fp-note {
    margin: var(--sp-3) 0 0;
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
    color: var(--ink-3);
}
.fp-note { margin-top: auto; padding-top: var(--sp-4); }
.fp-foot {
    flex-shrink: 0;
    display: flex;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-5) calc(var(--sp-3) + env(safe-area-inset-bottom));
    border-top: 1px solid #F1E9D9;
    background: #FFFDF9;
}
.fp-reset, .fp-done {
    height: var(--control-height-touch);
    border-radius: var(--radius-12);
    font-family: inherit;
    font-size: var(--text-sm);
    font-weight: 700;
    cursor: pointer;
    transition: filter var(--dur-fast) var(--ease-out);
}
.fp-reset { flex: 1; border: 1px solid #E7DCC6; background: #FFFDF9; color: var(--ink-2); }
.fp-done {
    flex: 1.6;
    border: 0;
    background: var(--brand);
    color: var(--paper);
    font-weight: 800;
    box-shadow: 0 6px 16px rgba(201, 138, 30, .26);
}
.fp-done:hover, .fp-reset:hover { filter: brightness(.97); }
</style>
