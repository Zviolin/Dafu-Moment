<template>
    <div class="page-wrap drafts-page">
        <!-- 标题行：返回 + 居中标题（P25） -->
        <PageHeader title="草稿箱" />

        <!-- 统计行 -->
        <div class="stat-row">
            <span>{{ loading ? '加载中…' : `共 ${drafts.length} 条草稿` }}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8A6A3A" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        </div>

        <!-- 草稿卡列表；draft-grid 仅为网格化容器，移动端 display:contents 不影响原布局 -->
        <template v-if="drafts.length">
            <div class="draft-grid">
                <div
                    v-for="(d, i) in drafts" :key="d.id"
                    class="card draft fade-up" :style="{ animationDelay: `${i * 0.04}s` }"
                >
                    <div class="head">
                        <span class="type">{{ d.kind === 'post' ? '动态草稿' : '点评草稿' }}</span>
                        <span class="time">{{ fmt_time(d.updated_at || d.created_at) }}</span>
                    </div>
                    <div class="sum">{{ d.summary }}</div>
                    <div v-if="d.thumbs?.length" class="thumbs">
                        <img v-for="(t, j) in d.thumbs" :key="j" :src="t" alt="" />
                    </div>
                    <div class="ops">
                        <span class="edit" @click="go_edit(d)">继续编辑</span>
                        <span class="del" @click="do_delete(d)">删除</span>
                    </div>
                </div>
            </div>
        </template>

        <!-- 空态插画 -->
        <div v-else class="empty fade-up">
            <img src="/assets/spare/R21.png" alt="空空如也" />
            <p>草稿箱空空的，想到什么就先存着吧</p>
        </div>
    </div>
</template>

<script setup>
/**
 * 草稿箱（/drafts）：对齐 P25 原型
 * - 草稿卡：类型签（点评/动态）+ 时间 + 摘要两行截断 + 缩略图 + 操作
 * - 继续编辑：点评 → /publish；动态 → /post-publish（携带草稿 id 供回填）
 * - 删除：二次确认后调后端软删除，再回读列表
 * - 数据：后端 /me/drafts（draft 表为唯一事实源）；表未就绪时展示空态，不回退 localStorage 假数据
 */

import PageHeader from '../components/page-header.vue';
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_draft } from '../api';

const router = useRouter();

const drafts = ref([]);
const loading = ref(false);

/** 后端时间 → 卡片展示（YYYY-MM-DD HH:mm） */
function fmt_time(v) {
    if (!v) return '';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v).slice(0, 16);
    return d.toLocaleString('zh-CN', { hour12: false }).slice(0, 16);
}

/** 从后端载入草稿；不可用 / 失败时保持空列表（页面展示空态） */
async function load_drafts() {
    loading.value = true;
    try {
        const data = await api_draft.list();
        drafts.value = Array.isArray(data && data.list) ? data.list : [];
    } catch {
        drafts.value = [];
    } finally {
        loading.value = false;
    }
}

/**
 * 继续编辑：点评 → /publish；动态 → /post-publish（携带草稿 id 供回填）
 * @param {Object} d
 */
function go_edit(d) {
    const path = d.kind === 'post' ? '/post-publish' : '/publish';
    router.push({ path, query: { draftId: d.id } });
}

/**
 * 删除草稿：二次确认后调后端软删除，再回读列表
 * @param {Object} d
 */
async function do_delete(d) {
    try {
        await ElMessageBox.confirm('删除后不可恢复，确认删除？', '删除草稿', {
            type: 'warning',
            confirmButtonText: '删除',
            cancelButtonText: '取消',
            confirmButtonClass: 'el-button--danger',
        });
    } catch { return; }
    try {
        await api_draft.remove(d.id);
        ElMessage.success('草稿已删除');
        await load_drafts();
    } catch { /* 拦截器已提示 */ }
}

/**
 * 返回上一页
 */
function go_back() {
    router.back();
}

onMounted(load_drafts);
</script>

<style scoped>
/* 标题行：返回浮钮 + 居中标题 */
.back { position: absolute; left: 0; }
.title { font-size: var(--text-base); font-weight: 700; }

/* 统计行 */
.stat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--sp-3) var(--sp-hair) 0;
    font-size: var(--text-xs);
    color: var(--ink-2);
}

/* 草稿卡（P25）：无框卡 + 弥散阴影 */
.card.draft { margin-top: var(--sp-3); }
.head { display: flex; align-items: center; }
/* 类型签：淡金底微圆角 */
.type {
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--ink-3);
    background: var(--brand-light);
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-6);
}
.time { margin-left: auto; font-size: var(--text-xs); color: var(--ink-2); }
/* 摘要两行截断 */
.sum {
    font-size: var(--text-xs);
    color: var(--ink);
    margin-top: var(--sp-3);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: var(--leading-xs);
}
.thumbs { display: flex; gap: var(--sp-3); margin-top: var(--sp-3); }
.thumbs img { width: 56px; height: 56px; border-radius: var(--radius-8); object-fit: cover; }
.ops { display: flex; justify-content: flex-end; gap: var(--sp-5); margin-top: var(--sp-3); font-size: var(--text-xs); }
.ops .edit { color: var(--brand); font-weight: 700; cursor: pointer; }
.ops .edit:hover { color: var(--brand-dark); }
.ops .del { color: var(--bad); cursor: pointer; opacity: .85; }
.ops .del:hover { opacity: 1; }

/* 空态插画 */
.empty { text-align: center; padding: var(--sp-7) 0 var(--sp-3); }
.empty img { width: 180px; margin: 0 auto; opacity: .9; }
.empty p { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-3); }

/* ===== 桌面适配（≥769）：草稿卡双列网格，标题/统计/空态跨全宽 ===== */
/* 网格化容器：移动端 display:contents 不产生任何盒影响，桌面才变 grid */
.draft-grid { display: contents; }
@media (min-width: 769px) {
    /* 草稿卡桌面 2 列网格，纵向间距由网格接管 */
    .draft-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--sp-3) var(--sp-4); align-items: start; }
    .card.draft { margin-top: 0; }
    /* 缩略图桌面适当加大 */
    .thumbs img { width: 72px; height: 72px; }
}

/* ===== 桌面适配（≥1200）：摘要与缩略图再加一档 ===== */
@media (min-width: 1200px) {
    /* 超宽屏：摘要字号升一档，长草稿更易扫读 */
    .sum { font-size: var(--text-sm); }
}
</style>
