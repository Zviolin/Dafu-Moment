<template>
    <header class="ph">
        <button class="icircle" type="button" aria-label="返回" @click="back">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
            </svg>
        </button>
        <b class="ph-title">{{ title }}</b>
        <div class="ph-right">
            <slot name="right"><i class="ph-hold" /></slot>
        </div>
    </header>
</template>

<script setup>
/**
 * 页面顶栏（返回 + 标题 + 右侧插槽）
 *
 * 原来 23 个页面各写一份：类名在 .topbar / .titlebar 之间摇摆，
 * 返回键有的是 <span>、有的是 <button>，右侧占位有的 40px、有的没有。
 * 统一成一个组件后：尺寸、间距、返回逻辑、无障碍标签只有一处定义。
 *
 * 用法：
 *   <PageHeader title="我的收藏" />
 *   <PageHeader title="消息"><template #right><router-link ... /></template></PageHeader>
 *
 * 返回逻辑：有浏览历史就回上一页，直接打开深链（历史为空）时回首页，避免点了没反应。
 */
import { useRouter } from 'vue-router';

defineProps({
    /** 顶栏标题 */
    title: { type: String, required: true },
});

const router = useRouter();

/**
 * 返回：优先回上一页，无历史时回首页
 */
function back() {
    if (window.history.length > 1) router.back();
    else router.push('/');
}
</script>

<style scoped>
/* 标题居中、返回键绝对定位在左：与改造前各页 .titlebar 的视觉一致
   （改造前 23 个页面都是「返回键贴左、标题居中」，不能因为抽组件就改成左对齐） */
.ph {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: var(--control-height-touch);
    padding-top: var(--sp-3);
}
.ph > .icircle {
    position: absolute;
    left: 0;
    top: calc(50% + var(--sp-3) / 2);
    transform: translateY(-50%);
}
.ph-title {
    max-width: calc(100% - 120px);
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: .5px;
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
/* 右侧插槽贴右，与返回键对称 */
.ph-right {
    position: absolute;
    right: 0;
    top: calc(50% + var(--sp-3) / 2);
    transform: translateY(-50%);
    display: flex;
    align-items: center;
}
.ph-hold { display: none; }
</style>
