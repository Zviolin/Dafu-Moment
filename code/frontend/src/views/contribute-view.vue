<template>
    <div class="page-wrap contrib">
        <PageHeader title="共建提交" />

        <!-- 说明：审核前不进公共搜索 -->
        <section class="card intro fade-up">
            <b>共建，让大福食刻更完整</b>
            <p>新点位、新档口、补菜品、信息纠错、档口入驻都从这里提交；<b>审核通过前不会出现在公共搜索结果中</b>。</p>
        </section>

        <!-- 提交类型：横向标签，替代原来三套页面的分散入口 -->
        <nav class="kinds fade-up" role="tablist" aria-label="提交类型">
            <button
                v-for="k in KINDS" :key="k.key"
                type="button" role="tab" :aria-selected="kind === k.key"
                class="kind" :class="{ on: kind === k.key }"
                @click="switch_kind(k.key)"
            >{{ k.name }}</button>
        </nav>

        <!-- ========== 表单 ========== -->
        <section class="card form-card fade-up">
            <!-- 挂靠选择：新档口挂点位，补菜品挂档口 -->
            <template v-if="kind === 'station'">
                <label class="f-label">所属点位<i> · 必填</i></label>
                <el-select v-model="parent_id" class="sel" filterable placeholder="选择已有点位" :loading="loading_parent">
                    <el-option v-for="c in canteens" :key="c.id" :label="c.name" :value="c.id" />
                </el-select>
            </template>
            <template v-else-if="kind === 'dish'">
                <label class="f-label">所属档口<i> · 必填</i></label>
                <el-select v-model="parent_id" class="sel" filterable placeholder="选择已有档口" :loading="loading_parent">
                    <el-option v-for="s in stations" :key="s.id" :label="`${s.canteenName} / ${s.name}`" :value="s.id" />
                </el-select>
            </template>

            <!-- 通用字段：名称 / 位置 / 说明 -->
            <template v-if="kind !== 'dish' && kind !== 'vendor'">
                <label class="f-label">{{ name_label }}<i> · 必填</i></label>
                <el-input v-model="form.name" :placeholder="name_ph" maxlength="40" />
            </template>

            <template v-if="kind === 'vendor'">
                <label class="f-label">档口名称<i> · 必填</i></label>
                <el-input v-model="form.name" placeholder="例：京元食堂三楼 · 老陈麻辣烫" maxlength="64" />

                <label class="f-label">联系人<i> · 必填</i></label>
                <el-input v-model="form.contact" placeholder="填写负责人姓名" maxlength="32" />

                <label class="f-label">手机号<i> · 必填</i></label>
                <el-input v-model="form.phone" placeholder="用于审核结果通知" maxlength="11" />
            </template>

            <template v-if="kind !== 'vendor' && kind !== 'dish'">
                <label class="f-label">所属位置<i v-if="kind !== 'correct'"> · 必填</i></label>
                <el-input v-model="form.location" placeholder="例：旗山校区 · 京元食堂三楼" maxlength="60" />
            </template>

            <template v-if="kind === 'point'">
                <label class="f-label">营业状态</label>
                <el-select v-model="form.biz_status" class="sel">
                    <el-option v-for="s in BIZ_STATUS" :key="s" :label="s" :value="s" />
                </el-select>
            </template>

            <template v-if="kind !== 'dish'">
                <label class="f-label">
                    {{ kind === 'correct' ? '纠错说明' : (kind === 'vendor' ? '经营简介' : '说明与佐证') }}
                    <i v-if="kind === 'correct'"> · 必填</i><i v-else> · 选填</i>
                </label>
                <el-input
                    v-model="form.desc" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }"
                    :maxlength="kind === 'vendor' ? 300 : 200" show-word-limit
                    :placeholder="desc_ph"
                />
            </template>
        </section>

        <!-- ========== 补菜品：批量行 ========== -->
        <section v-if="kind === 'dish'" class="card form-card fade-up">
            <div class="rows-head">
                <b>菜品条目</b><span>已添加 {{ dishes.length }} / {{ MAX_DISHES }} 条</span>
            </div>
            <div v-for="(d, i) in dishes" :key="i" class="dish-row">
                <input v-model="d.name" class="inp name" type="text" maxlength="64" placeholder="菜名（必填）" />
                <input v-model="d.price" class="inp price" type="text" inputmode="decimal" placeholder="价格" />
                <input v-model="d.taste" class="inp taste" type="text" maxlength="128" placeholder="口味，如 偏辣" />
                <button class="del" :disabled="dishes.length <= 1" aria-label="删除该条" @click="del_dish(i)">✕</button>
            </div>
            <button class="add" @click="add_dish">+ 再加一条</button>
            <p class="note">价格不确定可留空，不猜不编。</p>
        </section>

        <!-- ========== 我的提交记录（三页合并成一份，按类型筛选） ========== -->
        <div class="rec-head">
            <b>我的提交记录</b>
            <span>{{ records.length }} 条</span>
        </div>
        <p v-if="!records.length" class="rec-tip">还没有提交记录。</p>
        <article v-for="r in records" :key="r.id" class="card rec fade-up">
            <div class="rec-info">
                <b>{{ r.name }}</b>
                <span>
                    {{ r.type_name }} · {{ r.time }}
                    <template v-if="r.reason"> · 审核意见：{{ r.reason }}</template>
                </span>
            </div>
            <span class="state" :class="r.state">{{ STATE_TEXT[r.state] }}</span>
        </article>

        <!-- 底部提交条 -->
        <div class="subbar">
            <button class="sub-btn" :disabled="!can_submit || submitting" @click="submit">
                {{ submitting ? `提交中 ${done}/${total}…` : submit_text }}
            </button>
        </div>
    </div>
</template>

<script setup>
/**
 * 共建提交（/contribute）—— 合并原 cobuild / menu-collect / vendor-apply 三页
 *
 * 三个旧页面走的是同一个后端接口 POST /points-submit，只是 submitType 不同
 * （0 新点位 / 1 新档口 / 2 补菜品 / 3 档口入驻 / 4 信息纠错），
 * 却各写了一套表单、一套「我的提交记录」、一套底部提交条。
 * 合并后：一份记录列表按类型筛选，一套校验与提交逻辑，用户只记一个入口。
 *
 * 旧地址保留：/cobuild、/menu-collect、/vendor/apply 在 router 里 redirect 到本页并带上类型。
 */
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_content } from '../api';
import PageHeader from '../components/page-header.vue';

/* ---------------- 常量 ---------------- */

/** 提交类型：key 与后端 submitType 一一对应 */
const KINDS = [
    { key: 'point', name: '新点位', submit: 0, label: '新点位' },
    { key: 'station', name: '新档口', submit: 1, label: '新档口' },
    { key: 'dish', name: '补菜品', submit: 2, label: '新菜品' },
    { key: 'vendor', name: '档口入驻', submit: 3, label: '档口入驻' },
    { key: 'correct', name: '信息纠错', submit: 4, label: '信息纠错' },
];
const KIND_BY_KEY = Object.fromEntries(KINDS.map((k) => [k.key, k]));
const KIND_BY_SUBMIT = Object.fromEntries(KINDS.map((k) => [k.submit, k]));

const BIZ_STATUS = ['营业中', '已歇业', '待开业'];
const STATE_TEXT = { pending: '待审核', passed: '已通过', rejected: '已驳回' };
const STATE_BY_CODE = { 0: 'pending', 1: 'passed', 2: 'rejected' };
const MAX_DISHES = 10;

/* ---------------- 状态 ---------------- */

const route = useRoute();
const router = useRouter();

/** 当前类型，初始值取自 query（旧链接 redirect 时带上） */
const kind = ref(route.query.type && KIND_BY_KEY[route.query.type] ? route.query.type : 'point');

const form = reactive({ name: '', location: '', biz_status: '营业中', desc: '', contact: '', phone: '' });
const dishes = ref([{ name: '', price: '', taste: '' }]);
const parent_id = ref(null);
const canteens = ref([]);
const stations = ref([]);
const loading_parent = ref(false);
const records = ref([]);
const submitting = ref(false);
const done = ref(0);
const total = ref(0);

/* ---------------- 计算 ---------------- */

const name_label = computed(() => (kind.value === 'correct' ? '纠错对象名称' : `${KIND_BY_KEY[kind.value].label}名称`));

const name_ph = computed(() => {
    if (kind.value === 'dish') return '例：三楼麻辣烫的宽粉';
    if (kind.value === 'correct') return '例：京元食堂三楼麻辣烫（价格有误）';
    return '例：京元食堂三楼麻辣烫';
});

const desc_ph = computed(() => {
    if (kind.value === 'correct') return '说明哪里不对（如：价格已从 12 元调整为 14 元）';
    if (kind.value === 'vendor') return '主营品类、营业时间、招牌菜等，便于运营快速了解';
    return '简单描述（如：三楼新开的麻辣烫窗口，中午 11 点开始营业）';
});

const submit_text = computed(() => (kind.value === 'dish' ? `提交 ${dishes.value.length} 条菜品` : '提交审核'));

const can_submit = computed(() => {
    if (submitting.value) return false;
    if (kind.value === 'dish') return !!parent_id.value && dishes.value.some((d) => d.name.trim());
    if (kind.value === 'station' || kind.value === 'vendor') return !!parent_id.value || kind.value === 'vendor';
    return true;
});

/* ---------------- 数据加载 ---------------- */

/**
 * 拉取可挂靠点位（新档口用）
 */
async function load_canteens() {
    if (canteens.value.length) return;
    loading_parent.value = true;
    try {
        const rows = await api_content.canteens();
        canteens.value = Array.isArray(rows) ? rows : (rows?.list || []);
    } catch { canteens.value = []; } finally { loading_parent.value = false; }
}

/**
 * 拉取可挂靠档口（补菜品用）
 */
async function load_stations() {
    if (stations.value.length) return;
    loading_parent.value = true;
    try {
        const rows = await api_content.stations();
        stations.value = Array.isArray(rows) ? rows : (rows?.list || []);
    } catch { stations.value = []; } finally { loading_parent.value = false; }
}

/**
 * 我的提交记录：一次拉全量，按类型在本地分组（三个旧页面原来各拉一遍）
 */
async function load_records() {
    try {
        const res = await api_content.my_point_submits({ page: 1, size: 50 });
        const list = Array.isArray(res) ? res : (res?.list || []);
        records.value = list.map((r) => {
            const k = KIND_BY_SUBMIT[Number(r.submit_type)] || KIND_BY_SUBMIT[0];
            return {
                id: r.id,
                kind: k.key,
                type_name: k.name,
                name: (r.payload && (r.payload.name || r.payload.contact)) || '未命名',
                time: String(r.created_at || '').replace('T', ' ').slice(0, 16),
                state: STATE_BY_CODE[Number(r.audit_status)] || 'pending',
                reason: r.audit_comment || '',
            };
        });
    } catch { records.value = []; }
}

/* ---------------- 交互 ---------------- */

/**
 * 切换类型：清空挂靠与字段，按需懒加载选项，并把类型写回地址栏
 * @param {string} k - 类型 key
 */
function switch_kind(k) {
    if (kind.value === k) return;
    kind.value = k;
    parent_id.value = null;
    form.name = '';
    form.location = '';
    form.desc = '';
    form.contact = '';
    form.phone = '';
    form.biz_status = '营业中';
    dishes.value = [{ name: '', price: '', taste: '' }];
    router.replace({ path: '/contribute', query: { type: k } });
    if (k === 'station') load_canteens();
    if (k === 'dish') load_stations();
}

/**
 * 追加一条菜品（上限 MAX_DISHES）
 */
function add_dish() {
    if (dishes.value.length >= MAX_DISHES) {
        ElMessage.warning(`一次最多提交 ${MAX_DISHES} 条，可分多次提交`);
        return;
    }
    dishes.value.push({ name: '', price: '', taste: '' });
}

/**
 * 删除一条菜品（至少保留一行）
 * @param {number} i - 行号
 */
function del_dish(i) {
    if (dishes.value.length <= 1) return;
    dishes.value.splice(i, 1);
}

/* ---------------- 提交 ---------------- */

/**
 * 价格串转数字：空返回 null，非法返回 NaN（后端口径 price 可空且 ≥0）
 * @param {string} v - 输入值
 * @returns {number|null|NaN}
 */
function parse_price(v) {
    const t = String(v ?? '').trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
}

/**
 * 表单校验，返回 {ok, msg}
 * @returns {{ok: boolean, msg?: string}}
 */
function validate() {
    if (kind.value === 'vendor') {
        if (!form.name.trim()) return { ok: false, msg: '请填写档口名称' };
        if (!form.contact.trim()) return { ok: false, msg: '请填写联系人' };
        if (!/^1\d{10}$/.test(form.phone.trim())) return { ok: false, msg: '请填写 11 位手机号' };
        return { ok: true };
    }
    if (kind.value === 'dish') {
        if (!parent_id.value) return { ok: false, msg: '请选择菜品所属档口' };
        for (const [i, d] of dishes.value.entries()) {
            if (!d.name.trim()) return { ok: false, msg: `第 ${i + 1} 条还没填菜名` };
            if (Number.isNaN(parse_price(d.price))) return { ok: false, msg: `第 ${i + 1} 条价格格式不对，留空或填数字` };
        }
        return { ok: true };
    }
    if (kind.value === 'station' && !parent_id.value) return { ok: false, msg: '请选择档口所属点位' };
    if (!form.name.trim()) return { ok: false, msg: '请填写名称' };
    if (kind.value !== 'correct' && !form.location.trim()) return { ok: false, msg: '请填写所属位置' };
    if (kind.value === 'correct' && !form.desc.trim()) return { ok: false, msg: '请填写纠错说明' };
    return { ok: true };
}

/**
 * 组装单条提交体（submitType + targetId + payload）
 * @param {Object} [dish] - 补菜品时的单行
 * @returns {{submitType: number, targetId: number|null, payload: Object}}
 */
function build_body(dish) {
    const submitType = KIND_BY_KEY[kind.value].submit;
    if (kind.value === 'dish') {
        return {
            submitType,
            targetId: parent_id.value,
            payload: { name: dish.name.trim(), price: parse_price(dish.price), tasteTags: dish.taste.trim() },
        };
    }
    if (kind.value === 'vendor') {
        return {
            submitType,
            payload: {
                name: form.name.trim(),
                contact: form.contact.trim(),
                phone: form.phone.trim(),
                position: form.location.trim(),
                intro: form.desc.trim(),
            },
        };
    }
    const payload = { name: form.name.trim(), location: form.location.trim(), detail: form.desc.trim() };
    if (kind.value === 'point') {
        payload.type = 0;
        payload.bizStatus = form.biz_status;
    }
    return {
        submitType,
        targetId: kind.value === 'station' ? parent_id.value : null,
        payload,
    };
}

/**
 * 提交：补菜品逐条提交（避免并发触发限流），其余单条
 */
async function submit() {
    const v = validate();
    if (!v.ok) { ElMessage.warning(v.msg); return; }

    submitting.value = true;
    done.value = 0;
    try {
        if (kind.value === 'dish') {
            const rows = dishes.value.filter((d) => d.name.trim());
            total.value = rows.length;
            const failed = [];
            for (const r of rows) {
                try {
                    // eslint-disable-next-line no-await-in-loop -- 逐条提交避免并发触发限流
                    await api_content.submit_point(build_body(r));
                } catch { failed.push(r.name.trim()); }
                done.value += 1;
            }
            if (failed.length) {
                ElMessage.warning(`${rows.length - failed.length} 条已进入审核队列；失败 ${failed.length} 条：${failed.join('、')}（已保留，可直接重试）`);
                dishes.value = dishes.value.filter((d) => failed.includes(d.name.trim()));
                return;
            }
            ElMessage.success({ message: `${rows.length} 条菜品已进入审核队列，审核通过后全站可见`, duration: 3000 });
            dishes.value = [{ name: '', price: '', taste: '' }];
        } else {
            total.value = 1;
            await api_content.submit_point(build_body());
            done.value = 1;
            ElMessage.success({
                message: kind.value === 'vendor' ? '已提交，审核结果将通过通知中心告知' : '已进入审核队列，审核前不进入公共搜索结果',
                duration: 3000,
            });
            form.name = '';
            form.location = '';
            form.desc = '';
            form.contact = '';
            form.phone = '';
            form.biz_status = '营业中';
        }
        await load_records();
    } catch {
        // 错误提示已由 http 拦截器统一给出
    } finally {
        submitting.value = false;
    }
}

/* ---------------- 生命周期 ---------------- */

onMounted(() => {
    load_records();
    if (kind.value === 'station') load_canteens();
    if (kind.value === 'dish') load_stations();
});

// 地址栏 type 变化（浏览器前进后退 / 外部链接）时同步类型
watch(() => route.query.type, (t) => {
    if (t && KIND_BY_KEY[t] && t !== kind.value) kind.value = t;
});
</script>

<style scoped>
.contrib { padding-bottom: var(--space-160); }

/* 说明卡 */
.intro { margin-top: var(--sp-3); }
.intro b { font-size: var(--text-sm); }
.intro p { font-size: var(--text-xs); color: #5C4A2E; line-height: var(--leading-xs); margin: var(--sp-2) 0 0; }
.intro p b { font-size: var(--text-xs); color: var(--brand-dark); }

/* 类型标签：五个一行放不下时折行（不横向滚动——滚动的第五个「信息纠错」容易被漏看） */
.kinds {
    display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-4);
}
.kind {
    flex-shrink: 0; height: var(--control-height-sm);
    padding: 0 var(--sp-4);
    border: 1px solid var(--line); border-radius: var(--radius-pill);
    background: var(--paper); color: var(--ink-2);
    font-size: var(--text-xs); font-weight: 700; cursor: pointer;
    transition: background var(--dur-base) var(--ease-soft), color var(--dur-base) var(--ease-soft), border-color var(--dur-base) var(--ease-soft);
}
.kind.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }

/* 表单卡 */
.form-card { margin-top: var(--sp-3); }
.f-label { display: block; font-size: var(--text-xs); font-weight: 700; margin: var(--sp-5) 0 var(--sp-2); }
.f-label:first-child { margin-top: 0; }
.f-label i { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; }
.sel { width: 100%; }
.form-card :deep(.el-input__wrapper),
.form-card :deep(.el-select__wrapper) { min-height: var(--control-height-md); }
.form-card :deep(.el-textarea__inner) { padding: var(--sp-3); line-height: var(--leading-xs); }

/* 菜品行 */
.rows-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: var(--sp-3); }
.rows-head b { font-size: var(--text-xs); font-weight: 700; }
.rows-head span { font-size: var(--text-xs); color: var(--ink-2); }
.dish-row { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-2); }
.inp {
    height: var(--control-height-sm);
    border: 1px solid var(--line); border-radius: var(--radius-sm);
    background: var(--paper); padding: 0 var(--sp-3);
    font-size: var(--text-xs); color: var(--ink); min-width: 0;
}
.inp:focus { outline: none; border-color: var(--brand); }
.inp.name { flex: 2; }
.inp.price { flex: 1; }
.inp.taste { flex: 1.4; }
.del {
    width: var(--control-height-sm); flex-shrink: 0;
    border: none; border-radius: var(--radius-sm);
    background: var(--paper); color: var(--ink-2);
    font-size: var(--text-sm); cursor: pointer;
}
.del:hover:not(:disabled) { color: var(--bad); }
.del:disabled { opacity: .35; cursor: default; }
.add {
    width: 100%; height: var(--control-height-sm);
    border: 1px dashed var(--line); border-radius: var(--radius-sm);
    background: none; color: var(--ink-3);
    font-size: var(--text-xs); font-weight: 600; cursor: pointer;
}
.add:hover { color: var(--brand-dark); border-color: var(--brand); }
.note { font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); margin-top: var(--sp-2); }

/* 记录 */
.rec-head { display: flex; align-items: baseline; justify-content: space-between; padding: var(--sp-5) var(--sp-hair) 0; }
.rec-head b { font-size: var(--text-sm); }
.rec-head span { font-size: var(--text-xs); color: var(--ink-2); }
.rec { margin-top: var(--sp-3); padding: var(--sp-3) var(--sp-4); display: flex; align-items: center; gap: var(--sp-3); }
.rec-info { flex: 1; min-width: 0; }
.rec-info b { display: block; font-size: var(--text-xs); }
.rec-info span { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); line-height: var(--leading-xs); }
.state { font-size: var(--text-xs); padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); font-weight: 700; flex-shrink: 0; }
.state.pending { background: #FBF0D8; color: #A06A10; }
.state.passed { background: #E8F3E4; color: #3E7C3A; }
.state.rejected { background: #FDEEEA; color: #B03A2E; }
.rec-tip { text-align: center; font-size: var(--text-xs); color: var(--ink-2); padding: var(--sp-4) 0; }

/* 底部提交条 */
.subbar {
    position: fixed; left: 0; right: 0;
    bottom: calc(68px + env(safe-area-inset-bottom));
    z-index: 150;
    padding: var(--sp-3) var(--sp-4);
    background: var(--paper); border-top: 1px solid var(--line);
}
.sub-btn {
    width: 100%; height: var(--control-height-touch);
    border: none; border-radius: var(--radius-sm);
    background: var(--brand); color: var(--paper);
    font-size: var(--text-sm); font-weight: 800; cursor: pointer;
    transition: opacity var(--dur-base) var(--ease-soft);
}
.sub-btn:disabled { opacity: .45; cursor: default; }

@media (min-width: 769px) {
    .contrib { max-width: 680px; }
    .subbar { left: 50%; transform: translateX(-50%); width: 680px; bottom: 0; }
}
</style>
