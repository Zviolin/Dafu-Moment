<template>
    <div class="dash">
        <div class="page-head">
            <div>
                <h2>数据看板</h2>
                <p class="page-sub">近 30 天运营概览 · 数据源 <code>GET /admin/dashboard</code></p>
            </div>
            <div class="head-ops">
                <el-button size="small" :loading="loading" @click="load">刷新</el-button>
                <el-button size="small" type="primary" plain :loading="recalcing" @click="on_recalc">全量重算</el-button>
            </div>
        </div>

        <!-- 汇总卡：6 项核心指标 -->
        <div class="kpis">
            <div v-for="k in kpis" :key="k.key" class="kpi mac-card" :class="{ alert: k.alert && k.value > 0 }">
                <span class="kpi-label">{{ k.label }}</span>
                <b class="kpi-value">{{ k.value }}</b>
                <span class="kpi-hint">{{ k.hint }}</span>
            </div>
        </div>

        <div class="grid">
            <!-- 日评价量 -->
            <section class="card">
                <header class="card-head">
                    <b>日评价量</b>
                    <span class="muted">近 30 天 · 单位：条</span>
                </header>
                <svg v-if="reviews_bars.length" class="chart" viewBox="0 0 600 150" preserveAspectRatio="none">
                    <line x1="0" y1="120" x2="600" y2="120" stroke="#F0E6CE" stroke-width="1" />
                    <rect
                        v-for="(b, i) in reviews_bars"
                        :key="'rv' + i"
                        :x="b.x" :y="b.y" :width="b.w" :height="b.h"
                        fill="#C98A1E" opacity="0.82" rx="1"
                    >
                        <title>{{ b.label }}：{{ b.v }} 条</title>
                    </rect>
                </svg>
                <p v-else class="empty">近 30 天暂无评价数据</p>
                <div v-if="reviews_bars.length" class="axis">
                    <span>{{ reviews_bars[0].label }}</span>
                    <span>{{ reviews_bars[reviews_bars.length - 1].label }}</span>
                </div>
            </section>

            <!-- 日举报量 -->
            <section class="card">
                <header class="card-head">
                    <b>日举报量</b>
                    <span class="muted">近 30 天 · 单位：条</span>
                </header>
                <svg v-if="reports_bars.length" class="chart" viewBox="0 0 600 150" preserveAspectRatio="none">
                    <line x1="0" y1="120" x2="600" y2="120" stroke="#F0E6CE" stroke-width="1" />
                    <rect
                        v-for="(b, i) in reports_bars"
                        :key="'rp' + i"
                        :x="b.x" :y="b.y" :width="b.w" :height="b.h"
                        fill="#e5484d" opacity="0.72" rx="1"
                    >
                        <title>{{ b.label }}：{{ b.v }} 条</title>
                    </rect>
                </svg>
                <p v-else class="empty">近 30 天暂无举报数据</p>
                <div v-if="reports_bars.length" class="axis">
                    <span>{{ reports_bars[0].label }}</span>
                    <span>{{ reports_bars[reports_bars.length - 1].label }}</span>
                </div>
            </section>

            <!-- 评分分布 -->
            <section class="card">
                <header class="card-head">
                    <b>评分分布</b>
                    <span class="muted">仅统计已展示评价</span>
                </header>
                <div v-if="rating_rows.length" class="hbars">
                    <div v-for="r in rating_rows" :key="'rt' + r.score" class="hbar">
                        <span class="hbar-label">{{ r.score }} 分</span>
                        <div class="hbar-track">
                            <div class="hbar-fill" :style="{ width: r.pct + '%' }"></div>
                        </div>
                        <span class="hbar-val">{{ r.c }}</span>
                    </div>
                </div>
                <p v-else class="empty">暂无评分数据</p>
            </section>

            <!-- 审核吞吐 -->
            <section class="card">
                <header class="card-head">
                    <b>审核吞吐</b>
                    <span class="legend">
                        <i class="dot pass"></i>通过
                        <i class="dot off"></i>下架
                        <i class="dot rej"></i>屏蔽
                    </span>
                </header>
                <svg v-if="audit_bars.length" class="chart" viewBox="0 0 600 150" preserveAspectRatio="none">
                    <line x1="0" y1="120" x2="600" y2="120" stroke="#F0E6CE" stroke-width="1" />
                    <g v-for="(b, i) in audit_bars" :key="'ad' + i">
                        <rect :x="b.x" :y="b.y_pass" :width="b.w" :height="b.h_pass" fill="#3ba76a" opacity="0.8" rx="1">
                            <title>{{ b.label }} 通过：{{ b.passed }}</title>
                        </rect>
                        <rect :x="b.x" :y="b.y_off" :width="b.w" :height="b.h_off" fill="#f59e4c" opacity="0.85" rx="1">
                            <title>{{ b.label }} 下架：{{ b.offline }}</title>
                        </rect>
                        <rect :x="b.x" :y="b.y_rej" :width="b.w" :height="b.h_rej" fill="#e5484d" opacity="0.78" rx="1">
                            <title>{{ b.label }} 屏蔽：{{ b.rejected }}</title>
                        </rect>
                    </g>
                </svg>
                <p v-else class="empty">近 30 天暂无审核处置数据</p>
                <div v-if="audit_bars.length" class="axis">
                    <span>{{ audit_bars[0].label }}</span>
                    <span>{{ audit_bars[audit_bars.length - 1].label }}</span>
                </div>
            </section>
        </div>

        <!-- 待办快捷入口 -->
        <section class="card todo">
            <header class="card-head"><b>待办</b><span class="muted">点数字直达对应处理页</span></header>
            <div class="todo-row">
                <router-link class="todo-item" to="/admin/audit">
                    <b>{{ totals.pendingReviews || 0 }}</b><span>条评价待审</span>
                </router-link>
                <router-link class="todo-item" to="/admin/governance">
                    <b>{{ totals.openReports || 0 }}</b><span>条举报待处理</span>
                </router-link>
                <router-link class="todo-item" to="/admin/content?tab=submits">
                    <b>{{ totals.pendingSubmits || 0 }}</b><span>条点位提交待审</span>
                </router-link>
            </div>
        </section>

        <p v-if="error" class="err">加载失败：{{ error }}</p>
    </div>
</template>

<script setup>
/**
 * 数据看板（/admin/dashboard）
 * 契约：GET /admin/dashboard → { reviewsDaily, reportsDaily, ratingDist, auditDaily, totals }
 *   totals = { totalReviews, pendingReviews, openReports, totalUsers, pendingSubmits, totalPoints }
 * 图表为内联 SVG/条形，不引入 echarts（构建体积与主题配色一致性考虑）
 */
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api_admin } from '../../api/admin';

const loading = ref(false);
const recalcing = ref(false);
const error = ref('');
const raw = ref({ reviewsDaily: [], reportsDaily: [], ratingDist: [], auditDaily: [], totals: {} });

const totals = computed(() => raw.value.totals || {});

const kpis = computed(() => [
    { key: 'totalReviews', label: '累计评价', value: totals.value.totalReviews || 0, hint: '全部评价（含待审）' },
    { key: 'pendingReviews', label: '待审评价', value: totals.value.pendingReviews || 0, hint: '需人工处置', alert: true },
    { key: 'openReports', label: '待处理举报', value: totals.value.openReports || 0, hint: 'status = open', alert: true },
    { key: 'pendingSubmits', label: '待审点位提交', value: totals.value.pendingSubmits || 0, hint: '用户众包报点', alert: true },
    { key: 'totalUsers', label: '注册用户', value: totals.value.totalUsers || 0, hint: '含管理员' },
    { key: 'totalPoints', label: '点位数', value: totals.value.totalPoints || 0, hint: 'canteen 表行数' },
]);

/** MySQL DATE → MM-DD（兼容 Date 序列化后的 ISO 字符串） */
function day_label(v) {
    if (!v) return '';
    const s = String(v);
    const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[2]}-${m[3]}` : s.slice(0, 10);
}

/**
 * 单值柱状几何：视觉区 0..600 宽、基线 y=120、最高 110
 * 按「等分槽 + 柱宽封顶」定位：数据点少时不会把柱子拉成整块色板
 * @param {Array} rows - 原始行
 * @param {string} key - 取值字段
 */
function bar_series(rows, key) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return [];
    const max = Math.max(1, ...list.map((r) => Number(r[key]) || 0));
    const slot = 600 / list.length;
    const w = Math.min(slot * 0.72, 26);
    return list.map((r, i) => {
        const v = Number(r[key]) || 0;
        const h = v > 0 ? Math.max(2, (v / max) * 110) : 0;
        return {
            x: +(i * slot + (slot - w) / 2).toFixed(2),
            y: +(120 - h).toFixed(2),
            w: +w.toFixed(2),
            h: +h.toFixed(2),
            v,
            label: day_label(r.d),
        };
    });
}

const reviews_bars = computed(() => bar_series(raw.value.reviewsDaily, 'c'));
const reports_bars = computed(() => bar_series(raw.value.reportsDaily, 'c'));

const rating_rows = computed(() => {
    const list = Array.isArray(raw.value.ratingDist) ? raw.value.ratingDist : [];
    if (!list.length) return [];
    const max = Math.max(1, ...list.map((r) => Number(r.c) || 0));
    return list.map((r) => ({
        score: Number(r.score),
        c: Number(r.c) || 0,
        pct: Math.round(((Number(r.c) || 0) / max) * 100),
    }));
});

/** 审核吞吐堆叠柱：通过（底）/ 下架 / 屏蔽 */
const audit_bars = computed(() => {
    const list = Array.isArray(raw.value.auditDaily) ? raw.value.auditDaily : [];
    if (!list.length) return [];
    const pick = (r, k) => Number(r[k]) || 0;
    const max = Math.max(1, ...list.map((r) => pick(r, 'passed') + pick(r, 'offline') + pick(r, 'rejected')));
    const slot = 600 / list.length;
    const w = Math.min(slot * 0.72, 26);
    const scale = (v) => (v > 0 ? Math.max(1, (v / max) * 110) : 0);
    return list.map((r, i) => {
        const passed = pick(r, 'passed');
        const offline = pick(r, 'offline');
        const rejected = pick(r, 'rejected');
        const h_pass = scale(passed);
        const h_off = scale(offline);
        const h_rej = scale(rejected);
        const y_pass = 120 - h_pass;
        const y_off = y_pass - h_off;
        const y_rej = y_off - h_rej;
        return {
            x: +(i * slot + (slot - w) / 2).toFixed(2), w: +w.toFixed(2),
            passed, offline, rejected,
            y_pass: +y_pass.toFixed(2), h_pass: +h_pass.toFixed(2),
            y_off: +y_off.toFixed(2), h_off: +h_off.toFixed(2),
            y_rej: +y_rej.toFixed(2), h_rej: +h_rej.toFixed(2),
            label: day_label(r.d),
        };
    });
});

async function load() {
    loading.value = true;
    error.value = '';
    try {
        const data = await api_admin.dashboard();
        raw.value = {
            reviewsDaily: data.reviewsDaily || [],
            reportsDaily: data.reportsDaily || [],
            ratingDist: data.ratingDist || [],
            auditDaily: data.auditDaily || [],
            totals: data.totals || {},
        };
    } catch (e) {
        error.value = (e && e.message) || '未知错误';
    } finally {
        loading.value = false;
    }
}

async function on_recalc() {
    recalcing.value = true;
    try {
        await api_admin.recalc();
        ElMessage.success('聚合摘要全量重算已完成');
        await load();
    } catch (e) { /* 拦截器已提示 */ } finally {
        recalcing.value = false;
    }
}

onMounted(load);
</script>

<style scoped>
.dash { max-width: 1180px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); flex-wrap: wrap; }
.page-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.page-sub { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); }
.page-sub code { background: var(--brand-light); color: var(--brand-dark); padding: 1px var(--sp-2); border-radius: var(--radius-4); font-size: var(--text-xs); }
.head-ops { display: flex; gap: var(--sp-2); }

/* 汇总卡 */
.kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--sp-3); margin-bottom: var(--sp-4); }
.kpi {
    background: var(--paper);
    border-radius: var(--radius);
    border: 1px solid var(--line);
    padding: var(--sp-3) var(--sp-4);
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
}
.kpi.alert { border-color: #F3D9BC; background: #FFFBF2; }
.kpi-label { font-size: var(--text-xs); color: var(--ink-2); }
.kpi-value { font-size: var(--text-xl); font-weight: 800; color: var(--ink); line-height: var(--leading-xl); }
.kpi.alert .kpi-value { color: var(--brand-dark); }
.kpi-hint { font-size: var(--text-xs); color: var(--ink-2); }

/* 图表卡 */
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3); }
.card {
    background: var(--paper);
    border-radius: var(--radius);
    border: 1px solid var(--line);
    padding: var(--sp-4) var(--sp-4);
}
.card-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-2); }
.card-head b { font-size: var(--text-sm); color: var(--ink); }
.muted { font-size: var(--text-xs); color: var(--ink-2); }
.chart { display: block; width: 100%; height: 128px; }
.axis { display: flex; justify-content: space-between; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair); }
.empty { margin: 0; padding: var(--sp-6) 0; text-align: center; font-size: var(--text-xs); color: var(--ink-2); }
.legend { display: flex; align-items: center; gap: var(--sp-1); font-size: var(--text-xs); color: var(--ink-2); }
.dot { width: 7px; height: 7px; border-radius: var(--radius-2); display: inline-block; margin-left: var(--sp-2); }
.dot.pass { background: var(--good); }
.dot.off { background: var(--warn); }
.dot.rej { background: var(--bad); }

/* 横向条形（评分分布） */
.hbars { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-2) 0 var(--sp-1); }
.hbar { display: flex; align-items: center; gap: var(--sp-3); }
.hbar-label { width: 40px; flex: none; font-size: var(--text-xs); color: var(--ink-2); }
.hbar-track { flex: 1; height: 12px; background: #F7EFD9; border-radius: var(--radius-4); overflow: hidden; }
.hbar-fill { height: 100%; background: var(--brand); opacity: .85; border-radius: var(--radius-4); transition: width var(--dur-slow); }
.hbar-val { width: 42px; flex: none; text-align: right; font-size: var(--text-xs); color: var(--ink); font-weight: 600; }

/* 待办 */
.todo { margin-top: var(--sp-3); }
.todo-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-3); }
.todo-item {
    display: flex; align-items: baseline; gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-4);
    background: #FDF8EA;
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
    text-decoration: none;
    transition: background var(--dur-fast), border-color var(--dur-fast);
}
.todo-item:hover { background: var(--brand-light); border-color: #E6CF9E; }
.todo-item b { font-size: var(--text-lg); color: var(--brand-dark); font-weight: 800; }
.todo-item span { font-size: var(--text-xs); color: var(--ink-2); }

.err { margin-top: var(--sp-3); font-size: var(--text-xs); color: var(--bad); }

@media (max-width: 1080px) {
    .kpis { grid-template-columns: repeat(3, 1fr); }
    .grid { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
    .kpis { grid-template-columns: repeat(2, 1fr); }
    .todo-row { grid-template-columns: 1fr; }
    .chart { height: 104px; }
}
</style>
