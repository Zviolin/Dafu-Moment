<template>
    <div class="page-wrap rp">
        <!-- 顶部返回头 -->
        <div class="topbar">
            <span class="icircle back" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="t-title">举报</b>
            <i class="t-hold"></i>
        </div>

        <!-- 1. 被举报对象：必须从点评详情页带入（后端 report 以 review 为对象） -->
        <div v-if="subject_id" class="card obj fade-up">
            <span class="obj-ico" v-html="ICO_WARN"></span>
            <div class="obj-info">
                <b>{{ query_target || ('点评 #' + subject_id) }}</b>
                <span>{{ query_type || '用户点评' }}</span>
            </div>
            <span class="chip">{{ query_type_chip }}</span>
        </div>
        <div v-else class="card obj empty fade-up">
            <span class="obj-ico" v-html="ICO_WARN"></span>
            <div class="obj-info">
                <b>这里只展示你的举报处理进度</b>
                <span>如需举报，请在点评详情页点击「举报」进入</span>
            </div>
        </div>

        <!-- 2~5. 提交表单：仅在从点评带入对象时显示 -->
        <template v-if="subject_id">
            <!-- 举报类型四选一（单选行，选中琥珀圆点） -->
            <div class="card reason fade-up">
                <div
                    v-for="r in REASONS" :key="r"
                    class="rrow" :class="{ on: reason === r }"
                    @click="reason = r"
                >
                    <span class="radio"></span>
                    <span class="rn">{{ r }}</span>
                </div>
            </div>

            <!-- 补充说明 -->
            <el-input v-model="desc" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }" class="desc fade-up"
                maxlength="200" show-word-limit placeholder="补充说明（可选）…" />

            <!-- 截图佐证：本地预览 -->
            <div class="shot-zone fade-up">
                <div v-if="shot_url" class="shot-box">
                    <img class="shot-prev" :src="shot_url" alt="举报截图预览" />
                    <span class="shot-del" @click="remove_shot">移除</span>
                </div>
                <label v-else class="chip add-shot">
                    ＋ 添加截图
                    <input type="file" accept="image/*" hidden @change="on_shot_change" />
                </label>
            </div>

            <!-- 提交说明 -->
            <p class="tip fade-up">
                提交后由平台核实处理，处理结果将通过「获赞与消息」通知你；<br />重复举报同一内容会提示已受理。
            </p>
        </template>

        <!-- 6. 我的举报记录（读后端 report：待处理 / 已处理 / 已驳回） -->
        <div class="rec-head"><b>我的举报记录</b><span>{{ records.length }} 条</span></div>
        <div v-for="r in records" :key="r.id" class="card rec fade-up">
            <div class="rec-info">
                <b>{{ r.target }}</b>
                <span>{{ r.reason }} · 提交于 {{ r.time }}<template v-if="r.detail"> · {{ r.detail }}</template></span>
            </div>
            <span class="state" :class="r.status">{{ r.status_text }}</span>
        </div>

        <!-- 7. 管理处理说明 -->
        <p class="audit-note">管理处理保留时间、操作者、原因和处理结果，处理记录可追溯。</p>

        <div class="hold"></div>

        <!-- 底部固定提交条（无举报对象时隐藏，避免误导） -->
        <div v-if="subject_id" class="subbar">
            <button class="sub-btn" :disabled="submitting" @click="submit_report">
                {{ submitting ? '提交中…' : '提交举报' }}
            </button>
        </div>
    </div>
</template>

<script setup>
/**
 * 举报页（对齐 P30）：
 * 从点评详情页带 subjectType / subjectId 进入 → 选择举报类型（广告骚扰 / 辱骂攻击 /
 * 虚假信息 / 隐私泄露）→ 补充说明 → 截图本地预览 → 提交接 api_report.create；
 * 从「我的」页直接进入时只展示举报记录与处理进度（后端 report 以点评为对象）。
 * 我的举报记录读后端：待处理 / 已处理 / 已驳回。
 */
import { ref, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_report } from '../api';

const router = useRouter();
const route = useRoute();

/* ---------------- 常量 ---------------- */

// 举报类型四选一（提交时映射为后端 reason 1~4）
const REASONS = ['广告骚扰', '辱骂攻击', '虚假信息', '隐私泄露'];

// 警示三角自绘 SVG（G4，对象卡共用视觉）
const ICO_WARN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4L21 19H3z"/><path d="M12 10v4M12 16.5v.5"/></svg>';

/* ---------------- 状态 ---------------- */

const subject_type = ref(0);   // 复核对象类型（0 菜品 / 1 档口 / 2 食堂），沿用点评所属类型
const subject_id = ref(0);     // 被举报点评 id（为 0 表示从「我的」直接进入）
const query_target = ref('');  // query 带入的对象摘要
const query_type = ref('');
const reason = ref(REASONS[0]);
const desc = ref('');
const shot_url = ref(''); // 截图本地预览地址
const submitting = ref(false);
const records = ref([]);
const query_type_chip = ref('点评');

/* ---------------- 生命周期 ---------------- */

onMounted(() => {
    subject_id.value = Number(route.query.subjectId) || 0;
    subject_type.value = Number(route.query.subjectType) || 0;
    if (route.query.target) query_target.value = String(route.query.target);
    query_type.value = route.query.type ? String(route.query.type) : '用户点评';
    query_type_chip.value = route.query.type ? String(route.query.type) : '点评';
    load_records();
});

/**
 * 我的举报记录：读后端 report（status: open / resolved / rejected）
 */
async function load_records() {
    try {
        const res = await api_report.mine({ page: 1, size: 20 });
        const list = Array.isArray(res) ? res : (res?.list || []);
        records.value = list.map((r) => {
            const st = String(r.status);
            return {
                id: r.id,
                target: r.review_content ? `「${r.review_content}…」` : `点评 #${r.subject_id}`,
                reason: REASONS[Number(r.reason) - 1] || '违规内容',
                detail: r.detail || '',
                time: fmt_date(r.created_at),
                status: st === 'open' ? 'pending' : st === 'rejected' ? 'rejected' : 'done',
                status_text: st === 'open' ? '待处理' : st === 'rejected' ? '已驳回' : '已处理',
            };
        });
    } catch { records.value = []; }
}

/**
 * 时间格式：YYYY-MM-DD HH:mm
 * @param {string} s
 */
function fmt_date(s) {
    return s ? String(s).replace('T', ' ').slice(0, 16) : '';
}

/* ---------------- 交互 ---------------- */

/**
 * 返回上一页
 */
function go_back() {
    router.back();
}

/**
 * 选择举报截图：仅本地预览（TODO: 待后端上传接口）
 * @param {Event} e 文件选择事件
 */
function on_shot_change(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    shot_url.value = URL.createObjectURL(file);
    e.target.value = ''; // 允许重复选择同一文件
}

/**
 * 移除已选截图
 */
function remove_shot() {
    shot_url.value = '';
}

/**
 * 提交举报：接 api_report.create（subjectType / subjectId / reason / detail）
 */
async function submit_report() {
    if (!subject_id.value) {
        ElMessage.warning('请从点评详情页发起举报');
        return;
    }
    submitting.value = true;
    try {
        await api_report.create({
            subjectType: subject_type.value,
            subjectId: subject_id.value,
            reason: REASONS.indexOf(reason.value) + 1,
            detail: desc.value.trim(),
        });
        ElMessage.success({ message: '举报已受理，核实结果将通过「获赞与消息」通知', duration: 3000 });
        desc.value = '';
        shot_url.value = '';
        await load_records();
    } catch {
        // 错误文案已由 http 拦截器统一提示，此处仅兜底
    } finally {
        submitting.value = false;
    }
}
</script>

<style scoped>
/* 顶部返回头 */
.topbar { display: flex; align-items: center; justify-content: space-between; padding-top: var(--sp-3); min-height: 44px; }
.t-title { font-size: var(--text-base); font-weight: 700; letter-spacing: 0.5px; }
.t-hold { width: 40px; flex-shrink: 0; }
.icircle.back { color: var(--ink); }

/* 被举报对象卡 */
.obj { margin-top: var(--sp-3); display: flex; align-items: center; gap: var(--sp-3); }
.obj-ico {
    width: 34px; height: 34px; border-radius: var(--radius-circle);
    background: #FBF0D8; color: var(--ink-3);
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.obj-info { flex: 1; min-width: 0; }
.obj-info b { display: block; font-size: var(--text-xs); }
.obj-info span { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair); }

/* 手动输入对象 */
.f-label { display: block; font-size: var(--text-xs); font-weight: 700; margin: var(--sp-3) 0 0; }
.f-label i { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.obj-input { margin-top: var(--sp-2); }

/* 举报类型单选行 */
.reason { margin-top: var(--sp-3); padding: var(--sp-hair) var(--sp-4); }
.rrow { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-hair); cursor: pointer; }
.rrow + .rrow { border-top: 1px solid var(--line); }
.rrow .radio { width: 18px; height: 18px; border-radius: var(--radius-circle); border: 1.5px solid #D8CBB0; flex-shrink: 0; position: relative; }
.rrow.on .radio { border-color: var(--brand); }
.rrow.on .radio::after { content: ''; position: absolute; inset: 3px; border-radius: var(--radius-circle); background: var(--brand); }
.rrow .rn { font-size: var(--text-sm); font-weight: 600; }

/* 补充说明与截图 */
.desc { margin-top: var(--sp-3); }
.shot-zone { margin-top: var(--sp-3); }
.add-shot { cursor: pointer; }
.shot-box { display: inline-flex; align-items: center; gap: var(--sp-2); }
.shot-prev { width: 76px; height: 76px; object-fit: cover; border-radius: var(--radius-sm); border: 1px solid var(--line); }
.shot-del { font-size: var(--text-xs); color: var(--bad); cursor: pointer; }

/* 提交说明 */
.tip { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin: var(--sp-3) 0 0; line-height: var(--leading-xs); }

/* 举报记录 */
.rec-head { display: flex; align-items: baseline; justify-content: space-between; padding: var(--sp-5) var(--sp-hair) 0; }
.rec-head b { font-size: var(--text-sm); }
.rec-head span { font-size: var(--text-xs); color: var(--ink-2); }
.rec { margin-top: var(--sp-3); padding: var(--sp-3) var(--sp-4); display: flex; align-items: center; gap: var(--sp-3); }
.rec-info { flex: 1; min-width: 0; }
.rec-info b { display: block; font-size: var(--text-xs); }
.rec-info span { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); line-height: var(--leading-xs); }

/* 处理状态签 */
.state { font-size: var(--text-xs); padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); font-weight: 700; flex-shrink: 0; }
.state.pending { background: #FBF0D8; color: #a06a10; }
.state.done { background: #E8F3E4; color: #3E7C3A; }
.state.rejected { background: #F6E7E7; color: #A33A3A; }

/* 管理处理说明 */
.audit-note { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin: var(--sp-3) 0 0; line-height: var(--leading-xs); }

/* 给底部固定提交条让位 */
.hold { height: 84px; }
.rp { padding-bottom: var(--space-144); } /* 页尾让位 固定提交条 + tabbar */

/* 底部固定提交条（墨色按钮，对齐原型） */
.subbar {
    position: fixed; bottom: calc(72px + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%);
    width: 100%; max-width: none; padding: var(--sp-3) var(--sp-4);
    background: linear-gradient(transparent, var(--page) 30%); z-index: 8;
}
.sub-btn {
    display: block; width: 100%; height: var(--control-height-touch);
    background: var(--ink); color: var(--paper);
    border: none; border-radius: var(--radius-sm);
    font-size: var(--text-base); font-weight: 800; cursor: pointer;
    transition: opacity var(--dur-fast) var(--ease-out);
}
.sub-btn:disabled { opacity: .6; cursor: default; }
.sub-btn:not(:disabled):active { transform: translateY(1px); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 桌面：举报列收窄至 640px 并保持居中 */
    .rp { max-width: 640px; }
    /* 桌面：底部固定提交条与 640 内容列对齐（移动端仍为 480 手机档） */
    .subbar { max-width: 640px; }
}
</style>
