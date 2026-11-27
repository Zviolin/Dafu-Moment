<template>
    <!-- 收藏分组选择弹层：选组收藏 / 移动分组共用（T-09，AC06）；点组即生效，无需再按确定 -->
    <el-dialog
        :model-value="modelValue"
        :title="cur_num === null && currentGroup === null ? '收藏到分组' : '移动到分组'"
        width="320px"
        append-to-body
        @update:model-value="$emit('update:modelValue', $event)"
    >
        <div class="gp-list">
            <div
                v-for="g in rows" :key="g.value"
                class="gp-row" :class="{ on: is_on(g) }"
                role="button"
                @click="pick(g)"
            >
                <span class="gp-ico">
                    <!-- 想吃/常吃复用全站素材图标；自定义用自绘标签（G4 禁汉字图标） -->
                    <img v-if="g.listType === 0" src="/assets/icons/icon-want.png" alt="" />
                    <img v-else-if="g.listType === 1" src="/assets/icons/icon-eaten.png" alt="" />
                    <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></svg>
                </span>
                <div class="gp-txt">
                    <b>{{ g.label }}</b>
                    <span v-if="g.desc">{{ g.desc }}</span>
                </div>
                <svg v-if="is_on(g)" class="gp-ok" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </div>

            <!-- 行内新建分组：创建成功后直接选中该组并回调 -->
            <div v-if="creating" class="gp-new">
                <input
                    ref="input_ref" v-model="new_name" maxlength="20"
                    placeholder="分组名称，如：夜宵清单" @keyup.enter="submit_new"
                />
                <button :disabled="busy" @click="submit_new">{{ busy ? '创建中' : '创建' }}</button>
            </div>
            <div v-if="!rows.length" class="gp-empty">还没有自定义分组</div>
        </div>
        <template #footer>
            <div class="gp-foot">
                <el-button v-if="!creating" @click="start_new">＋ 新建分组</el-button>
                <el-button @click="$emit('update:modelValue', false)">取消</el-button>
            </div>
        </template>
    </el-dialog>
</template>

<script setup>
/**
 * 收藏分组选择器（T-09）：
 * 打开时自动拉取本人自定义分组（接口失败降级为只有想吃/常吃）；
 * 支持行内新建分组——创建成功直接选中新组并 emit('confirm', {listType, groupId, label})。
 * 点组即生效并关闭，父级负责写收藏接口。
 */
import { ref, computed, watch, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import { api_favorite } from '../api';

const props = defineProps({
    // 弹层显隐（v-model）
    modelValue: { type: Boolean, default: false },
    // 当前分组：0 想吃 / 1 常吃 / 2 自定义（null=未收藏）
    current: { type: [Number, null], default: null },
    // 自定义分组 ID（current=2 时用于高亮所在分组）
    currentGroup: { type: [Number, String, null], default: null },
});

const emit = defineEmits(['update:modelValue', 'confirm']);

const custom = ref([]);       // 本人自定义分组 [{id, group_name, fav_count}]
const creating = ref(false);  // 是否展开新建输入框
const new_name = ref('');
const busy = ref(false);
const input_ref = ref(null);

const cur_num = computed(() => (props.current === null || props.current === undefined ? null : Number(props.current)));

/** 行数据：想吃 / 常吃 + 各自定义分组 */
const rows = computed(() => [
    { value: 'l0', listType: 0, groupId: null, label: '想吃', desc: '将作为餐品转盘的随机池' },
    { value: 'l1', listType: 1, groupId: null, label: '常吃' },
    ...custom.value.map((g) => ({
        value: `g${g.id}`, listType: 2, groupId: Number(g.id), label: g.group_name, desc: '自定义分组',
    })),
]);

/**
 * 分组高亮：内置组比 listType，自定义组比 group_id
 * @param {Object} g - 行数据
 * @returns {boolean}
 */
function is_on(g) {
    if (g.listType === 2) return props.currentGroup !== null && props.currentGroup !== undefined && Number(props.currentGroup) === g.groupId;
    return cur_num.value === g.listType;
}

/** 打开时重置并拉取自定义分组 */
watch(() => props.modelValue, async (v) => {
    if (!v) return;
    creating.value = false;
    new_name.value = '';
    try {
        const raw = await api_favorite.groups();
        custom.value = Array.isArray(raw) ? raw : (raw?.list || []);
    } catch {
        custom.value = [];
    }
});

function close() {
    emit('update:modelValue', false);
}

/**
 * 选组：当前组只关闭；其他组立即回调
 * @param {Object} g - 行数据
 */
function pick(g) {
    if (!is_on(g)) emit('confirm', { listType: g.listType, groupId: g.groupId, label: g.label });
    close();
}

/** 展开新建输入框 */
function start_new() {
    creating.value = true;
    nextTick(() => input_ref.value?.focus());
}

/** 创建分组：成功后直接选中它 */
async function submit_new() {
    const name = new_name.value.trim();
    if (!name) { ElMessage.warning('请输入分组名称'); return; }
    if (busy.value) return;
    busy.value = true;
    try {
        const g = await api_favorite.create_group(name);
        const id = Number(g.id);
        custom.value.push({ id, group_name: g.groupName || name, fav_count: 0 });
        emit('confirm', { listType: 2, groupId: id, label: g.groupName || name });
        close();
    } catch {
        // 重名/上限等由拦截器提示，保留输入框可改名重试
    } finally {
        busy.value = false;
    }
}
</script>

<style scoped>
/* 组列表：行高 52，选中态淡金底（P22 语言） */
.gp-list { display: flex; flex-direction: column; gap: var(--sp-2); }
.gp-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
    border: 1px solid transparent;
}
.gp-row.on { background: var(--brand-light); border-color: var(--line); }
/* 行首图标：28px 淡金圆底（与设置页 .rico 同语言）；素材图 16px 内缩 */
.gp-ico {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-circle);
    background: var(--brand-light);
    color: var(--ink-3);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}
.gp-row.on .gp-ico { background: var(--paper); }
.gp-ico img { width: 16px; height: 16px; object-fit: contain; }
.gp-txt { flex: 1; min-width: 0; }
.gp-txt b { font-size: var(--text-sm); font-weight: 700; }
.gp-txt span { display: block; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-hair); }
.gp-ok { color: var(--brand); flex-shrink: 0; }

/* 行内新建分组 */
.gp-new { display: flex; gap: var(--sp-2); margin-top: var(--sp-hair); }
.gp-new input {
    flex: 1; min-width: 0;
    height: 34px; padding: 0 var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--paper);
    font-size: var(--text-xs); color: var(--ink);
    outline: none;
}
.gp-new input:focus { border-color: var(--brand); }
.gp-new button {
    flex-shrink: 0;
    padding: 0 var(--sp-4);
    border: none; border-radius: var(--radius-sm);
    background: var(--brand); color: var(--ink);
    font-size: var(--text-xs); font-weight: 700; cursor: pointer;
}
.gp-new button:disabled { opacity: .6; cursor: default; }
.gp-empty { padding: var(--sp-2) var(--sp-hair); font-size: var(--text-xs); color: var(--ink-3); }
.gp-foot { display: flex; justify-content: space-between; }
</style>
