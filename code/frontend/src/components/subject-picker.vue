<template>
    <div class="subject-picker">
        <!-- 只读展示当前点评对象：写点评只能从对应店铺/档口/菜品详情页进入 -->
        <div class="sp-current">
            <svg class="sp-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></svg>
            <span class="sp-cur-main">
                <b class="sp-cur-name">{{ current_name || '加载中…' }}</b>
                <span class="sp-cur-sub">{{ current_sub }}</span>
            </span>
            <span class="sp-lock">当前点评</span>
        </div>
    </div>
</template>

<script setup>
/**
 * SubjectPicker：只读展示当前点评对象
 * - 只能从对应店铺 / 档口 / 菜品详情页点击「写评价」进入，页面内不提供任何对象切换
 * - fill(subject) 反查三级名称用于展示，同时向父级抛出点评对象以加载评分维度
 */
import { ref, computed } from 'vue';
import { api_content } from '../api';

const canteen_id = ref(null);
const station_id = ref(null);
const dish_id = ref(null);
const canteens = ref([]);
const stations = ref([]);
const dishes = ref([]);

const emit = defineEmits(['change']);

const canteen_name = computed(() => canteens.value.find((c) => c.id === canteen_id.value)?.name || '');
const station_name = computed(() => stations.value.find((s) => s.id === station_id.value)?.name || '');
const dish_name = computed(() => dishes.value.find((d) => d.id === dish_id.value)?.name || '');

/** 当前对象名称（最深一级） */
const current_name = computed(() => dish_name.value || station_name.value || canteen_name.value);
/** 当前对象层级说明 */
const current_sub = computed(() => {
    if (dish_name.value) return station_name.value ? `菜品 · ${station_name.value}` : '菜品';
    if (station_name.value) return canteen_name.value ? `档口 · ${canteen_name.value}` : '档口';
    if (canteen_name.value) return '食堂';
    return '正在获取点评对象';
});

/**
 * 初始化食堂列表（仅用于名称展示）
 */
async function init() {
    const data = await api_content.canteens();
    canteens.value = Array.isArray(data) ? data : (data?.list || []);
}

/**
 * 加载窗口列表（仅用于名称展示）
 */
async function load_stations() {
    station_id.value = null;
    dish_id.value = null;
    dishes.value = [];
    if (!canteen_id.value) return;
    const data = await api_content.canteen_detail(canteen_id.value);
    stations.value = data.stations;
}

/**
 * 加载菜品列表（仅用于名称展示）
 */
async function load_dishes() {
    if (!station_id.value) {
        dishes.value = [];
        return;
    }
    const data = await api_content.station_detail(station_id.value);
    dishes.value = data.dishes;
}

/**
 * 外部回填（从详情页带参进入 / 编辑点评）
 * @param {{subjectType:number, subjectId:number}} subject
 */
async function fill(subject) {
    if (!subject) return;
    if (subject.subjectType === 0) {
        const d = await api_content.dish_detail(subject.subjectId);
        canteen_id.value = d.dish.canteen_id;
        await load_stations();
        station_id.value = d.dish.station_id;
        await load_dishes();
        dish_id.value = subject.subjectId;
    } else if (subject.subjectType === 1) {
        const s = await api_content.station_detail(subject.subjectId);
        canteen_id.value = s.station.canteen_id;
        await load_stations();
        station_id.value = subject.subjectId;
        await load_dishes();
    } else {
        canteen_id.value = subject.subjectId;
        await load_stations();
    }
    emit('change', subject);
}

defineExpose({ fill });
init();
</script>

<style scoped>
.subject-picker { display: flex; flex-direction: column; }

/* 当前对象：只读卡片，无箭头、无点击态 */
.sp-current {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    width: 100%;
    padding: var(--sp-3) var(--sp-3);
    border-radius: var(--radius-12);
    border: 1px solid var(--line);
    background: var(--paper);
    color: var(--ink);
}
.sp-ico { flex-shrink: 0; color: var(--brand); }
.sp-cur-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.sp-cur-name { font-size: var(--text-sm); font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-cur-sub { font-size: var(--text-xs); color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-lock {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--brand-dark);
    border: 1px solid rgba(178, 132, 63, .3);
    border-radius: var(--radius-pill);
    padding: var(--sp-hair) var(--sp-2);
    background: var(--brand-light);
}
</style>
