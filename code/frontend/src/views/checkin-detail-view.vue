<template>
    <div class="page-wrap ck-detail">
        <div v-if="failed" class="empty-tip card">这条打卡走丢了，回社区看看别的吧</div>

        <template v-else-if="item">
            <!-- 顶部作者栏 -->
            <div class="topbar">
                <button class="icircle" aria-label="返回" @click="go_back">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
                </button>
                <img class="avatar-fix av" :src="avatar_src" alt="头像" />
                <div class="who">
                    <div class="name">{{ item.nickname }}</div>
                    <div class="time">{{ time_ago(item.createdAt) }}</div>
                </div>
                <button v-if="item.isOwner" class="del-btn" @click="remove">删除</button>
            </div>

            <!-- 打卡主体：点位 + 日期 + 可见性（点击跳转所属食堂详情） -->
            <section class="card ck-main fade-up" :class="{ linkable: item.canteenId }" :title="item.canteenId ? '查看食堂详情' : ''" @click="go_canteen">
                <div class="ck-head">
                    <h1 class="ck-shop">{{ item.canteenName }}</h1>
                    <span class="chip">{{ item.checkinDate }}</span>
                    <span class="vis-tag">{{ VIS_TEXT[item.visibility] || '公开' }}</span>
                    <span v-if="item.canteenId" class="ck-arrow" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                    </span>
                </div>
                <div v-if="item.dishes.length" class="ck-dishes">
                    <span v-for="d in item.dishes" :key="d.id" class="chip">{{ d.name }}</span>
                </div>
                <p v-if="item.note" class="ck-note">{{ item.note }}</p>
            </section>

            <!-- 打卡照片 -->
            <section v-if="item.photos.length" class="photo-grid fade-up">
                <img v-for="(k, i) in item.photos" :key="i" :src="img_url(k)" loading="lazy" alt="打卡照片" />
            </section>

            <!-- 来源提示：打卡本身不进入社区流，只作为动态引用对象 -->
            <p class="from-tip">这条打卡通过动态引用被分享 · 打卡内容不直接进入社区内容流</p>
        </template>
    </div>
</template>

<script setup>
/**
 * 打卡详情（/checkin/:id）：动态引用块的跳转落点
 * - 可见性：1 公开 / 2 仅作者本人（他人访问 403）/ 3 匿名（作者脱敏）
 * - 本人可删除；删除后返回社区
 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_checkin } from '../api';
import { invalidate_page } from '../utils/page-cache';
import { time_ago, avatar_url } from '../utils/format';

const route = useRoute();
const router = useRouter();

const item = ref(null);
const failed = ref(false);

/** 可见性文案 */
const VIS_TEXT = { 1: '公开', 2: '仅自己可见', 3: '匿名' };

/** 作者头像：对象键走 /img 代理，缺省用站内默认头像 */
const avatar_src = computed(() => avatar_url(item.value?.avatar_object_key));

/**
 * 图片地址：对象键走 /img 代理，完整链接与站内路径原样返回
 * @param {string} k
 * @returns {string}
 */
function img_url(k) {
    const s = String(k || '');
    if (!s) return '';
    return /^(https?:|blob:|\/)/.test(s) ? s : `/img/${s}`;
}

/**
 * 加载打卡详情（接口失败即失败态，无假数据兜底）
 */
async function load() {
    failed.value = false;
    const id = Number(route.params.id);
    if (!Number.isInteger(id) || id <= 0) { failed.value = true; return; }
    try {
        item.value = await api_checkin.get(id);
    } catch {
        failed.value = true;
        item.value = null;
    }
}

/**
 * 删除自己的打卡：二次确认后调接口并回社区
 */
async function remove() {
    try {
        await ElMessageBox.confirm('删除后不可恢复，确定删除这条打卡吗？', '删除打卡', {
            type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
        });
    } catch { return; }
    try {
        await api_checkin.remove(item.value.id);
        ElMessage.success('已删除');
        invalidate_page('/circle');
        invalidate_page('/footprint');
        router.replace('/circle');
    } catch { /* 拦截器已提示 */ }
}

/**
 * 跳转打卡所属食堂详情
 */
function go_canteen() {
    if (item.value?.canteenId) router.push(`/canteen/${item.value.canteenId}`);
}

/**
 * 返回上一页（无历史时回社区）
 */
function go_back() {
    if (window.history.state && window.history.state.back) router.back();
    else router.push('/circle');
}

onMounted(load);
</script>

<style scoped>
/* 顶部作者栏 */
.topbar { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) 0 var(--sp-2); }
.av { width: 36px; height: 36px; border-radius: var(--radius-circle); object-fit: cover; flex-shrink: 0; }
.who { flex: 1; min-width: 0; }
.name { font-size: var(--text-sm); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.time { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair); }
.del-btn {
    flex-shrink: 0; border: 1px solid var(--line); background: var(--paper);
    color: var(--ink-3); font-size: var(--text-xs); padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm); cursor: pointer;
}
.del-btn:hover { color: var(--bad); border-color: var(--bad); }

/* 打卡主体 */
.ck-main { margin-top: var(--sp-3); }
.ck-main.linkable { cursor: pointer; transition: box-shadow var(--dur-fast) var(--ease-out); }
.ck-main.linkable:hover { box-shadow: var(--shadow-soft); }
.ck-main.linkable:hover .ck-shop { color: var(--brand-dark); }
.ck-arrow {
    margin-left: auto; width: 24px; height: 24px; border-radius: var(--radius-circle);
    background: var(--page); color: var(--ink-3);
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.ck-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
.ck-shop { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.vis-tag { font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); background: var(--page); padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-6); }
.ck-dishes { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.ck-note { margin: var(--sp-3) 0 0; font-size: var(--text-sm); line-height: var(--leading-sm); white-space: pre-wrap; word-break: break-word; color: var(--ink); }

/* 照片网格 */
.photo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-2); margin-top: var(--sp-3); }
.photo-grid img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: var(--radius-sm); display: block; }

.empty-tip { text-align: center; color: var(--ink-2); padding: var(--space-64) 0; }
.from-tip { margin-top: var(--sp-4); text-align: center; font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }

/* 桌面限宽居中 */
@media (min-width: 769px) {
    .ck-detail { max-width: 720px; }
    .photo-grid { grid-template-columns: repeat(4, 1fr); }
}
</style>
