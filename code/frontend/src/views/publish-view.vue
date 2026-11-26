<template>
    <div class="page-wrap publish-page">
        <!-- 发布点评（对齐 P10-发布点评.html）：顶栏 → 对象选择 → 场景化维度包子打分 → 正文 → 图片 → 标签 → 匿名 → 发布 -->
        <!-- 顶部栏：返回 + 居中标题 -->
        <div class="topbar">
            <span class="icircle" @click="$router.back()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </span>
            <b class="topbar-title">{{ is_edit ? '修改点评' : '写点评' }}</b>
            <span class="topbar-hold"></span>
        </div>

        <!-- 写点评：对象 / 评分 / 正文 / 图 / 标签 / 匿名整合为一张卡片，减少页面高度 -->
        <template v-if="subject || resolving">
        <div class="card block review-card">
            <!-- 点评对象：只读展示，写点评只能从对应店铺/档口/菜品详情页进入 -->
            <section class="fsec">
                <div class="block-title">点评对象</div>
                <subject-picker ref="picker_ref" @change="on_subject" />
            </section>

            <!-- 评分：默认只显示「综合」，点选后分项默认同分；展开更多维度 -->
            <section class="fsec">
                <div class="block-title">评分</div>
                <template v-if="dims.length">
                    <div class="dimrow dimrow-overall">
                        <div class="dname">
                            <span class="dname-main"><b>综合</b><em class="dname-sub">整体感受</em></span>
                            <span class="dval">{{ overall_score ? overall_score + ' 星' : '未评分' }}</span>
                        </div>
                        <div class="stars">
                            <img
                                v-for="i in 5" :key="`o${i}`" :src="`/assets/stars/s${i}.png`" :alt="`${i} 星`"
                                :class="{ on: i <= overall_score }" @click="set_overall(i)"
                            />
                        </div>
                    </div>

                    <div v-if="dims_open" class="dims-ext">
                        <div v-for="d in dims" :key="d.key" class="dimrow">
                            <div class="dname">
                                <span class="dname-main"><b>{{ d.name }}</b></span>
                                <span class="dval">{{ form.dimensionScores[d.key] ? form.dimensionScores[d.key] + ' 星' : '未评分' }}</span>
                            </div>
                            <div class="stars">
                                <img
                                    v-for="i in 5" :key="i" :src="`/assets/stars/s${i}.png`" :alt="`${i} 星`"
                                    :class="{ on: i <= (form.dimensionScores[d.key] || 0) }" @click="set_dim(d.key, i)"
                                />
                            </div>
                        </div>
                    </div>

                    <button v-if="!dims_open" class="dims-more" @click="dims_open = true">
                        <span class="dm-main">展开更多维度</span>
                        <span class="dm-sub">{{ dim_names }}</span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                    </button>
                    <button v-else class="dims-less" @click="dims_open = false">收起分项评分</button>
                </template>
                <div v-else-if="subject" class="dim-empty">维度加载中…</div>
                <div v-else class="dim-empty">正在获取点评对象…</div>
            </section>

            <!-- 正文 -->
            <section class="fsec">
                <div class="block-title">想说的话</div>
                <div class="composer">
                    <textarea
                        v-model="form.content" class="composer-input" rows="3" maxlength="1000"
                        aria-label="点评正文"
                        placeholder="味道怎么样？分量足不足？值不值这个价？真实体验帮到更多同学"
                    ></textarea>
                    <div class="composer-foot">
                        <span class="composer-tip">
                            <template v-if="content_len < 20">再写 {{ 20 - content_len }} 字，真实体验更有参考价值</template>
                            <template v-else>写得很具体，同学会感谢你的</template>
                        </span>
                        <span class="composer-count" :class="{ ready: content_len >= 20 }">{{ content_len }}/1000</span>
                    </div>
                </div>
            </section>

            <!-- 实拍图 -->
            <section class="fsec">
                <div class="block-title">实拍图（≤3 张）</div>
                <image-uploader ref="uploader_ref" @update:keys="form.imageKeys = $event" />
            </section>

            <!-- 标签 + 匿名 -->
            <section class="fsec sec-last">
                <div class="block-title">打标签</div>
                <div class="chip-row">
                    <span v-for="t in TAGS" :key="t" class="chip" :class="{ on: form.tags.includes(t) }" @click="toggle_tag(t)">{{ t }}</span>
                </div>
                <div class="anon-row">
                    <span>匿名同学（隐藏昵称与头像）</span>
                    <el-switch v-model="form.isAnonymous" />
                </div>
            </section>
        </div>

        <el-button type="primary" size="large" class="submit-btn" :loading="submitting" @click="do_submit">
            {{ is_edit ? '保存修改' : '发布点评' }}
        </el-button>
        </template>

        <!-- 无来源入口：不提供选择，引导去店铺/菜品详情页 -->
        <div v-else class="card block entry-empty">
            <b class="ee-title">写点评需要先选好店铺</b>
            <p class="ee-sub">请从店铺、档口或菜品详情页点击「写评价」进入</p>
            <button class="ee-btn" @click="$router.push('/search')">去搜索店铺</button>
        </div>

        <!-- 机审结果反馈 -->
        <el-dialog v-model="result_open" :title="result_title" width="400px">
            <p>{{ result_msg }}</p>
            <template #footer>
                <el-button @click="result_open = false">知道了</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 点评发布页（暖纸奶油风改版，对齐 P10）：
 * 对象选择 → 场景化维度包子打分（dimensions 动态）→ 正文 → 图传 → 标签 → 匿名 → 机审三路反馈
 * 保留原有 create/update 提交字段名与全部业务逻辑
 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_review, api_content } from '../api';
import ImageUploader from '../components/image-uploader.vue';
import SubjectPicker from '../components/subject-picker.vue';

const TAGS = ['推荐', '踩雷', '量大', '实惠', '偏辣', '清淡', '少油'];

const route = useRoute();
const router = useRouter();
const picker_ref = ref(null);
const uploader_ref = ref(null);
const submitting = ref(false);
const is_edit = ref(false);
const edit_id = ref(null);
const subject = ref(null);
// 对象加载中（来源参数回填期间），用于避免闪现空态
const resolving = ref(false);
// 维度配置（由点评对象的 canteen_type 动态拉取）
const dims = ref([]);
// 综合评分（第一行，默认只显示这一行；点选后所有分项同分）
const overall_score = ref(0);
// 分项评分是否展开（引导大按钮控制）
const dims_open = ref(false);
// 编辑模式待回填的分项评分（等维度配置就绪后写入）
const pending_scores = ref(null);
// 编辑模式待回填的综合分
const pending_overall = ref(null);
const result_open = ref(false);
const result_status = ref(0);
const result_msg = ref('');

const form = ref({
    dimensionScores: {},
    content: '', imageKeys: [], tags: [], isAnonymous: false,
});

const content_len = computed(() => form.value.content.length);
// 展开按钮副文案：列出被折叠的维度名
const dim_names = computed(() => dims.value.map((d) => d.name).join(' · '));
const result_title = computed(() => ({ 0: '发布成功', 1: '已提交，审核中', 3: '未通过机审' }[result_status.value] || '结果'));

/**
 * 综合评分点选：作为第一行默认值，所有分项同步为同一分数（可再展开单独调整）
 * @param {number} v - 1~5 星
 */
function set_overall(v) {
    overall_score.value = v;
    for (const d of dims.value) form.value.dimensionScores[d.key] = v;
}

/**
 * 星级包子点选：分数记录进原表单字段 dimensionScores
 * @param {string} key - 维度键
 * @param {number} v - 1~5 星
 */
function set_dim(key, v) {
    form.value.dimensionScores[key] = v;
}

/**
 * 按对象类型拉详情取 canteen_type
 * @param {{subjectType:number, subjectId:number}} s
 */
async function fetch_canteen_type(s) {
    if (s.subjectType === 0) {
        const d = await api_content.dish_detail(s.subjectId);
        return d.dish.canteen_type;
    }
    if (s.subjectType === 1) {
        const d = await api_content.station_detail(s.subjectId);
        return d.station.canteen_type;
    }
    const d = await api_content.canteen_detail(s.subjectId);
    return d.canteen.type;
}

/**
 * 加载维度配置并重置已填分项（默认 0 星 = 全灰，必须用户主动打分）
 * 说明：测试记录第 1 条要求评分默认呈灰色，避免「没点过也显示 5 星」的误导
 * @param {number} canteenType
 */
async function load_dims(canteenType) {
    dims.value = await api_content.dimensions(canteenType);
    const scores = {};
    for (const d of dims.value) scores[d.key] = 0;
    form.value.dimensionScores = scores;
    overall_score.value = 0;
    dims_open.value = false;
    // 编辑模式：维度就绪后回填原分
    if (pending_scores.value) {
        for (const d of dims.value) {
            if (pending_scores.value[d.key] != null) scores[d.key] = pending_scores.value[d.key];
        }
        pending_scores.value = null;
    }
    // 编辑模式：回填综合分（无原综合分时取分项均值）
    if (pending_overall.value != null) {
        overall_score.value = pending_overall.value;
        pending_overall.value = null;
    } else if (dims.value.length) {
        const vals = dims.value.map((d) => scores[d.key] || 0);
        if (vals.every((v) => v > 0)) overall_score.value = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
}

/**
 * 对象选择回调：拉对象详情 → 拉维度配置（切换对象即重置已填维度）
 * @param {Object|null} s
 */
async function on_subject(s) {
    // 回填/联动过程中的同值重复事件不重复拉维度
    if (s && subject.value && s.subjectType === subject.value.subjectType && s.subjectId === subject.value.subjectId) return;
    subject.value = s;
    if (!s) {
        dims.value = [];
        form.value.dimensionScores = {};
        overall_score.value = 0;
        dims_open.value = false;
        return;
    }
    try {
        const ct = await fetch_canteen_type(s);
        await load_dims(ct);
    } catch { /* 拦截器已提示（对象不存在等） */ }
}

/**
 * 标签切换
 * @param {string} t
 */
function toggle_tag(t) {
    const arr = form.value.tags;
    const i = arr.indexOf(t);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(t);
}

/**
 * 提交（机审三路反馈）
 */
async function do_submit() {
    if (!subject.value) {
        ElMessage.warning('请从店铺或菜品详情页进入写点评');
        return;
    }
    // 分项完整性校验：每个维度都需打分（1-5）
    const missing = dims.value.some((d) => {
        const v = form.value.dimensionScores[d.key];
        return !(v >= 1 && v <= 5);
    });
    if (missing) {
        ElMessage.warning('还有分项没打分哦');
        return;
    }
    submitting.value = true;
    try {
        const payload = {
            subjectType: subject.value.subjectType,
            subjectId: subject.value.subjectId,
            dimensionScores: form.value.dimensionScores,
            content: form.value.content,
            isAnonymous: form.value.isAnonymous,
            tags: form.value.tags,
            imageKeys: form.value.imageKeys,
        };
        if (is_edit.value) {
            const res = await api_review.update(edit_id.value, payload);
            handle_result(res.status, res.reason);
        } else {
            const res = await api_review.create(payload);
            handle_result(res.status, res.reason);
        }
    } finally {
        submitting.value = false;
    }
}

/**
 * 机审结果处理：VISIBLE→toast+跳详情；PENDING→说明；BANNED→理由
 * @param {number} status
 * @param {string} reason
 */
function handle_result(status, reason) {
    result_status.value = status;
    if (status === 0) {
        ElMessage.success('已发布！');
        go_dish();
    } else if (status === 1) {
        result_msg.value = '你的点评已提交人工审核，预计 1 小时内完成，审核通过后会展示在详情页。';
        result_open.value = true;
    } else {
        result_msg.value = `你的点评未通过机审：${reason}。如认为误判，可在「我的点评」中查看申诉入口。`;
        result_open.value = true;
    }
}

/**
 * 跳回被评对象详情页（菜品 / 窗口 / 点位）
 */
function go_dish() {
    result_open.value = false;
    if (subject.value) {
        const t = subject.value.subjectType;
        if (t === 0) router.push(`/dish/${subject.value.subjectId}`);
        else if (t === 1) router.push(`/station/${subject.value.subjectId}`);
        else router.push(`/canteen/${subject.value.subjectId}`);
    } else {
        router.push('/');
    }
}

onMounted(async () => {
    // 编辑模式
    if (route.query.reviewId) {
        is_edit.value = true;
        edit_id.value = Number(route.query.reviewId);
        const mine = await api_review.my_reviews();
        const r = mine.find((x) => x.id === edit_id.value);
        if (r) {
            // 编辑已有点评：对象固定，只读展示
            // 分项评分先暂存，等对象回填触发维度加载后再写入表单
            pending_scores.value = { ...(r.dimensionScores || {}) };
            pending_overall.value = Number(r.overallScore) || null;
            form.value.content = r.content;
            form.value.imageKeys = r.images || [];
            form.value.tags = r.tags;
            form.value.isAnonymous = false;
            // 图片回填
            setTimeout(() => uploader_ref.value && uploader_ref.value.fill(r.images || []), 100);
            // 对象回填（触发 on_subject → 拉维度 → 回填分项）
            resolving.value = true;
            setTimeout(async () => {
                if (picker_ref.value) await picker_ref.value.fill({ subjectType: r.subjectType, subjectId: r.subjectId });
                resolving.value = false;
            }, 100);
        }
        return;
    }
    // 详情页带参进入：只读展示当前对象
    if (route.query.type && route.query.id) {
        resolving.value = true;
        setTimeout(async () => {
            if (picker_ref.value) await picker_ref.value.fill({
                subjectType: Number(route.query.type), subjectId: Number(route.query.id),
            });
            resolving.value = false;
        }, 100);
    }
});
</script>

<style scoped>
.publish-page { max-width: 560px; }
/* 顶部栏：返回 + 居中标题 */
.topbar {
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding: var(--sp-2) 0;
    color: var(--ink);
}
.topbar-title {
    flex: 1;
    text-align: center;
    font-size: var(--text-base);
    font-weight: 700;
}
.topbar-hold { width: 40px; flex-shrink: 0; }
/* 内容卡块：纵向 14px 节奏（P10 密度），标题与内容间距 10px */
.block { margin-top: var(--sp-4); }
/* 写点评单卡整合：对象/评分/正文/图/标签/匿名在一张卡内，虚线分段 */
.review-card { padding: var(--sp-hair) var(--sp-4); }
/* 卡内分段：独立类名，避免命中全局 .sec 的分栏标题样式 */
.fsec { padding: var(--sp-4) 0; }
.fsec + .fsec { border-top: 1px dashed var(--line); }
.sec-last { padding-bottom: var(--sp-4); }
.block-title {
    font-size: var(--text-sm);
    font-weight: 700;
    margin-bottom: var(--sp-3);
    display: flex;
    align-items: baseline;
    gap: var(--sp-2);
}
/* 想说的话：便签式输入区，暖金聚焦 + 底部字数栏 */
.composer {
    border: 1px solid var(--line);
    border-radius: var(--radius-16);
    background: linear-gradient(180deg, #FFFEF9 0%, #FDF8EC 100%);
    padding: var(--sp-4) var(--sp-4) 0;
    transition: border-color var(--dur-base), box-shadow var(--dur-base);
}
.composer:focus-within {
    border-color: #E2BF74;
    box-shadow: 0 0 0 3px rgba(201, 138, 30, .1), 0 6px 18px rgba(114, 86, 32, .06);
}
.composer-input {
    display: block;
    width: 100%;
    min-height: 84px;
    max-height: 320px;
    overflow-y: auto;
    border: 0;
    outline: 0;
    resize: none;
    field-sizing: content;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: var(--text-sm);
    line-height: var(--leading-sm);
    letter-spacing: .2px;
}
.composer-input::placeholder { color: #B9AE95; }
.composer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    margin-top: var(--sp-2);
    padding: var(--sp-3) 0 var(--sp-3);
    border-top: 1px dashed var(--line);
}
.composer-tip { font-size: var(--text-xs); color: var(--warn); }
.composer-count {
    flex: none;
    padding: var(--sp-hair) var(--sp-2);
    border-radius: var(--radius-pill);
    background: #F5EEDD;
    color: var(--ink-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: background var(--dur-base), color var(--dur-base);
}
.composer-count.ready { background: var(--brand-light); color: var(--brand-dark); }
/* 无来源入口：引导回店铺详情 */
.entry-empty { text-align: center; padding: var(--sp-6) var(--sp-5); }
.ee-title { display: block; font-size: var(--text-base); font-weight: 800; color: var(--ink); }
.ee-sub { margin-top: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.ee-btn {
    margin-top: var(--sp-4);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--brand);
    color: var(--paper);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 700;
    padding: var(--sp-2) var(--sp-5);
    cursor: pointer;
}
.ee-btn:hover { filter: brightness(1.06); }
/* 维度行：虚线分隔，标题与包子行间距 ≥12px */
.dimrow { padding: var(--sp-3) 0 var(--sp-3); }
.dimrow + .dimrow { border-top: 1px dashed var(--line); }
.dimrow:first-of-type { padding-top: var(--sp-hair); }
.dname {
    font-size: var(--text-xs);
    font-weight: 700;
    margin-bottom: var(--sp-3);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
}
.dval { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.dname-main { display: inline-flex; align-items: baseline; gap: var(--sp-2); }
.dname-sub { font-style: normal; font-size: var(--text-xs); font-weight: 400; color: var(--ink-2); }
/* 第一行综合：浅金底卡，作为评分入口的视觉焦点 */
.dimrow-overall {
    margin: var(--sp-hair) 0 var(--sp-2);
    padding: var(--sp-3);
    border-radius: var(--radius-12);
    background: var(--brand-light);
}
.dimrow-overall + .dimrow { border-top: 0; }
/* 展开更多维度：引导大按钮 */
.dims-more {
    width: 100%;
    margin-top: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    border: 1px dashed var(--line);
    border-radius: var(--radius-12);
    background: var(--brand-light);
    color: var(--ink);
    font-family: inherit;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    cursor: pointer;
}
.dims-more:hover { border-color: var(--brand); }
.dm-main { font-size: var(--text-sm); font-weight: 800; color: var(--brand-dark); flex-shrink: 0; }
.dm-sub {
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
}
.dims-more svg { flex-shrink: 0; color: var(--brand-dark); }
.dims-less {
    width: 100%;
    margin-top: var(--sp-3);
    padding: var(--sp-2) 0;
    border: 0;
    background: none;
    color: var(--ink-2);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
}
.dims-ext .dimrow:first-of-type { border-top: 1px dashed var(--line); }
/* 星级包子选择器：选中高亮放大、未选中半透明 */
.stars { display: flex; gap: var(--sp-3); justify-content: center; }
.stars img {
    width: 42px;
    height: 42px;
    object-fit: contain;
    opacity: 0.4;
    /* 未选中统一灰度，避免彩色插画被误认为已评分 */
    filter: grayscale(1) contrast(0.9);
    cursor: pointer;
    transition: opacity var(--dur-fast), transform var(--dur-fast), filter var(--dur-fast);
}
.stars img.on { opacity: 1; filter: none; transform: scale(1.08); }
.stars img:hover { opacity: 0.75; }
.dim-empty { font-size: var(--text-sm); color: var(--ink-2); }
/* 标签 chips：微圆角，选中墨底 */
.chip-row { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
.chip {
    font-size: var(--text-xs);
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm);
    background: var(--brand-light);
    color: var(--ink-3);
    cursor: pointer;
    font-weight: 600;
}
.chip.on { background: var(--ink); color: var(--paper); }
/* 匿名行：与标签分段 */
.anon-row {
    display: flex; justify-content: space-between; align-items: center;
    font-size: var(--text-sm); color: var(--ink);
    margin-top: var(--sp-4); padding-top: var(--sp-3);
    border-top: 1px dashed var(--line);
}
/* 提交：通栏主按钮 */
.submit-btn { width: 100%; margin-top: var(--sp-4); height: var(--control-height-touch); font-size: var(--text-base); }

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 桌面：点评列收窄至 680px 并保持居中（覆盖移动端 560px 档） */
    .publish-page { max-width: 680px; }
    /* 桌面：单卡内部左右留白略增 */
    .review-card { padding: var(--sp-1) var(--sp-5); }
}
</style>
