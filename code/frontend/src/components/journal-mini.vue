<template>
  <!-- 手账引用预览：card=小卡片，image=按画布排版的图片式缩略图 -->
  <div class="jm" :class="mode === 'image' ? 'jm-image' : 'jm-card'">
    <template v-if="mode === 'image'">
      <div ref="stage_ref" class="jm-stage">
        <div class="jm-paper" :class="`bg-${bg}`" :style="paper_style">
          <div v-for="(b, i) in layout" :key="i" class="jm-blk" :style="blk_style(b)">
            <img v-if="b.kind === 'sticker'" :src="b.src" alt="" />
            <span v-else class="jm-txt" :style="{ color: `#${b.color}`, fontSize: `${b.size}px` }">{{ b.text }}</span>
          </div>
          <span v-if="journal?.date" class="jm-stamp">{{ journal.date }}</span>
        </div>
      </div>
      <div v-if="showCaption" class="jm-cap"><span>手账</span><b>{{ title || '美食手账' }}</b></div>
    </template>

    <template v-else>
      <div class="jm-thumb" :class="`bg-${bg}`" :style="thumb_style">
        <span class="jm-mark">手账</span>
      </div>
      <div class="jm-meta">
        <b>{{ title || '美食手账' }}</b>
        <span>{{ journal?.date || '' }}</span>
      </div>
    </template>
  </div>
</template>

<script setup>
/**
 * 手账引用预览（只读）
 * - 数据来自动态 links 中保存的手账快照（bg / bg_src / layout / date）
 * - image 模式按编辑器 750×1000 画布等比缩放渲染，视觉上等同手账图片
 * - card 模式只展示背景缩略与标题日期，适合瀑布流小卡片
 */
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { abs_url } from '../utils/asset-base';

const props = defineProps({
    journal: { type: Object, default: null },
    mode: { type: String, default: 'card' },
    title: { type: String, default: '' },
    showCaption: { type: Boolean, default: true },
});

/** 画布逻辑尺寸（与 journal-editor / journal-detail 同口径） */
const CANVAS_W = 750;
const CANVAS_H = 1000;

const bg = computed(() => Number(props.journal?.bg) || 0);
const layout = computed(() => (Array.isArray(props.journal?.layout) ? props.journal.layout : []));

const stage_ref = ref(null);
const scale = ref(0.25);
let ro = null;

/** 画布容器：宽 100%，高按 3:4 预留 */
const paper_style = computed(() => ({
    transform: `scale(${scale.value})`,
    backgroundImage: bg.value === 3 && props.journal?.bg_src ? `url(${abs_url(props.journal.bg_src)})` : undefined,
}));

/** 小卡片缩略背景 */
const thumb_style = computed(() => (
    bg.value === 3 && props.journal?.bg_src
        ? { backgroundImage: `url(${abs_url(props.journal.bg_src)})` }
        : {}
));

/**
 * 排版块定位（与手账详情同口径）
 * @param {Object} b
 * @returns {Object}
 */
function blk_style(b) {
    return {
        left: `${b.x}px`,
        top: `${b.y}px`,
        width: `${b.w}px`,
        zIndex: b.z || 1,
        transform: `rotate(${b.rot || 0}deg)`,
    };
}

onMounted(() => {
    if (props.mode !== 'image' || !stage_ref.value) return;
    scale.value = (stage_ref.value.clientWidth || 240) / CANVAS_W;
    if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect?.width || 0;
            if (w > 0) scale.value = w / CANVAS_W;
        });
        ro.observe(stage_ref.value);
    }
});

onBeforeUnmount(() => {
    if (ro) { ro.disconnect(); ro = null; }
});
</script>

<style scoped>
.jm { width: 100%; }

/* 图片模式：3:4 画布 */
.jm-stage {
    position: relative;
    width: 100%;
    padding-top: 133.3333%;
    overflow: hidden;
    border-radius: var(--radius-8);
    border: 1px solid var(--line);
    background: var(--paper);
}
.jm-paper {
    position: absolute;
    top: 0;
    left: 0;
    width: 750px;
    height: 1000px;
    transform-origin: top left;
    background-size: cover;
    background-position: center;
    background-repeat: no-repeat;
}
.jm-blk { position: absolute; }
.jm-blk img { display: block; width: 100%; filter: drop-shadow(0 4px 8px rgba(58, 46, 26, .18)); }
.jm-txt {
    display: block;
    background: #FFFEF7;
    border: 1.5px solid #EAD9B4;
    border-radius: var(--radius-12);
    padding: var(--sp-2) var(--sp-3);
    line-height: var(--leading-base);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
.jm-stamp {
    position: absolute;
    left: 28px;
    bottom: 22px;
    font-size: var(--text-lg);
    font-weight: 700;
    color: var(--ink-3);
    letter-spacing: 1px;
}
.jm-cap { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); padding: 0 var(--sp-hair); }
.jm-cap span {
    flex-shrink: 0; font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark);
    background: var(--brand-light); border-radius: var(--radius-4); padding: var(--sp-hair) var(--sp-2);
}
.jm-cap b { font-size: var(--text-xs); font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 小卡片模式 */
.jm-card {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-2);
    border-radius: var(--radius-8);
    background: var(--page);
    border: 1px solid var(--line);
}
.jm-thumb {
    width: 44px;
    height: 56px;
    border-radius: var(--radius-6);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background-size: cover;
    background-position: center;
}
.jm-mark {
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--brand-dark);
    background: rgba(255, 253, 245, .82);
    border-radius: var(--radius-4);
    padding: var(--sp-hair) var(--sp-2);
}
.jm-meta { min-width: 0; }
.jm-meta b {
    display: block;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.jm-meta span { display: block; margin-top: var(--sp-1); font-size: var(--text-xs); color: var(--ink-2); }

/* 纸张背景（与手账详情同口径） */
.bg-0 {
    background: var(--paper) linear-gradient(var(--paper-line, #EADFC6) 1px, transparent 1px),
        linear-gradient(90deg, var(--paper-line, #EADFC6) 1px, transparent 1px);
    background-size: 40px 40px;
    background-position: 10px 10px;
}
.bg-1 {
    background: var(--paper) radial-gradient(rgba(201, 138, 30, .22) 1.6px, transparent 1.6px);
    background-size: 40px 40px;
    background-position: 10px 10px;
}
.bg-2 { background: #EFE0C3; }
</style>
