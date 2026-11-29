<template>
    <div class="ai">
        <div class="page-head">
            <div>
                <h2>AI 供应商与平台模型</h2>
                <p class="page-sub">
                    供应商注册表（模型设置下拉与官方文档链接数据源）· 平台托管模型（后台配密钥，用户端免配置直接选用）
                </p>
            </div>
        </div>

        <!-- ============ 供应商注册表 ============ -->
        <section class="panel">
            <header class="panel-head">
                <div>
                    <b>供应商注册表</b>
                    <span class="muted">{{ providers.length }} 家 · 协议仅 openai / anthropic</span>
                </div>
                <div class="panel-ops">
                    <el-button size="small" :loading="busy.providers" @click="load_providers">刷新</el-button>
                    <el-button size="small" type="primary" @click="open_provider()">新增供应商</el-button>
                </div>
            </header>

            <el-table :data="providers" v-loading="busy.providers" size="small" stripe>
                <el-table-column label="排序" width="66">
                    <template #default="{ row }"><span class="mono">{{ row.sortOrder }}</span></template>
                </el-table-column>
                <el-table-column prop="name" label="名称" min-width="120" show-overflow-tooltip />
                <el-table-column label="标识" width="120">
                    <template #default="{ row }"><code class="code">{{ row.providerKey }}</code></template>
                </el-table-column>
                <el-table-column prop="protocol" label="协议" width="92" />
                <el-table-column prop="baseUrl" label="接口地址" min-width="180" show-overflow-tooltip>
                    <template #default="{ row }"><span class="mono">{{ row.baseUrl || '—' }}</span></template>
                </el-table-column>
                <el-table-column label="文档" width="120">
                    <template #default="{ row }">
                        <a v-if="row.modelDocUrl" :href="row.modelDocUrl" target="_blank" rel="noopener" class="link">模型文档</a>
                        <a v-if="row.consoleUrl" :href="row.consoleUrl" target="_blank" rel="noopener" class="link">控制台</a>
                        <span v-if="!row.modelDocUrl && !row.consoleUrl" class="muted">—</span>
                    </template>
                </el-table-column>
                <el-table-column label="启用" width="72">
                    <template #default="{ row }">
                        <el-switch
                            :model-value="Number(row.enabled) === 1"
                            size="small"
                            @change="(v) => toggle_provider(row, v)"
                        />
                    </template>
                </el-table-column>
                <el-table-column label="操作" width="112" fixed="right">
                    <template #default="{ row }">
                        <el-button link type="primary" size="small" @click="open_provider(row)">编辑</el-button>
                        <el-button link type="danger" size="small" @click="remove_provider(row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </section>

        <!-- ============ 平台托管模型 ============ -->
        <section class="panel">
            <header class="panel-head">
                <div>
                    <b>平台托管模型</b>
                    <span class="muted">{{ platform_models.length }} 个 · 密钥仅回显掩码，留空表示保留原密钥</span>
                </div>
                <div class="panel-ops">
                    <el-button size="small" :loading="busy.platform" @click="load_platform">刷新</el-button>
                    <el-button size="small" type="primary" @click="open_platform()">新增模型</el-button>
                </div>
            </header>

            <el-table :data="platform_models" v-loading="busy.platform" size="small" stripe>
                <el-table-column label="排序" width="66">
                    <template #default="{ row }"><span class="mono">{{ row.sortOrder }}</span></template>
                </el-table-column>
                <el-table-column prop="name" label="展示名" min-width="130" show-overflow-tooltip />
                <el-table-column prop="protocol" label="协议" width="92" />
                <el-table-column prop="modelId" label="模型 ID" min-width="150" show-overflow-tooltip />
                <el-table-column prop="baseUrl" label="接口地址" min-width="170" show-overflow-tooltip>
                    <template #default="{ row }"><span class="mono">{{ row.baseUrl || '—' }}</span></template>
                </el-table-column>
                <el-table-column label="密钥" width="120">
                    <template #default="{ row }"><span class="mono">{{ row.keyMasked || '未配置' }}</span></template>
                </el-table-column>
                <el-table-column label="启用" width="72">
                    <template #default="{ row }">
                        <el-switch
                            :model-value="Number(row.enabled) === 1"
                            size="small"
                            @change="(v) => toggle_platform(row, v)"
                        />
                    </template>
                </el-table-column>
                <el-table-column label="操作" width="172" fixed="right">
                    <template #default="{ row }">
                        <el-button link type="primary" size="small" @click="open_platform(row)">编辑</el-button>
                        <el-button link type="success" size="small" :loading="testing_id === row.id" @click="test_saved(row)">连通测试</el-button>
                        <el-button link type="danger" size="small" @click="remove_platform(row)">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>

            <div v-if="test_result" class="test-box" :class="test_result.ok ? 'ok' : 'bad'">
                <b>{{ test_result.ok ? '连通正常' : '连通失败' }}</b>
                <span class="mono">模型 {{ test_result.model }} · {{ test_result.latencyMs }} ms</span>
                <span v-if="test_result.reply">回复：{{ test_result.reply }}</span>
                <span v-if="test_result.error">错误：{{ test_result.error }}</span>
                <span v-if="test_result.hint" class="hint">{{ test_result.hint }}</span>
            </div>
        </section>

        <!-- ============ 供应商表单 ============ -->
        <el-dialog v-model="dlg_provider.show" :title="dlg_provider.id ? '编辑供应商' : '新增供应商'" width="480px">
            <el-form label-width="88px">
                <el-form-item label="名称" required>
                    <el-input v-model="dlg_provider.form.name" maxlength="64" placeholder="如：DeepSeek" />
                </el-form-item>
                <el-form-item label="标识" required>
                    <el-input v-model="dlg_provider.form.providerKey" maxlength="32" placeholder="2-32 位小写字母/数字/下划线，如 deepseek" />
                </el-form-item>
                <el-form-item label="协议">
                    <el-select v-model="dlg_provider.form.protocol" style="width:100%">
                        <el-option value="openai" label="openai（OpenAI 兼容）" />
                        <el-option value="anthropic" label="anthropic（Claude 原生）" />
                    </el-select>
                </el-form-item>
                <el-form-item label="接口地址">
                    <el-input v-model="dlg_provider.form.baseUrl" placeholder="https://api.example.com/v1" />
                </el-form-item>
                <el-form-item label="控制台">
                    <el-input v-model="dlg_provider.form.consoleUrl" placeholder="https://platform.example.com" />
                </el-form-item>
                <el-form-item label="模型文档">
                    <el-input v-model="dlg_provider.form.modelDocUrl" placeholder="https://docs.example.com/models" />
                </el-form-item>
                <el-form-item label="排序">
                    <el-input v-model="dlg_provider.form.sortOrder" placeholder="数字，小的在前" />
                </el-form-item>
                <el-form-item label="启用">
                    <el-switch v-model="dlg_provider.form.enabled" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_provider.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_provider.submitting" @click="save_provider">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 平台模型表单 ============ -->
        <el-dialog v-model="dlg_platform.show" :title="dlg_platform.id ? '编辑平台模型' : '新增平台模型'" width="480px">
            <el-form label-width="88px">
                <el-form-item label="套用模板">
                    <el-select
                        v-model="dlg_platform.form.template"
                        style="width:100%"
                        placeholder="选择供应商模板，或自定义"
                        @change="apply_template"
                    >
                        <el-option value="" label="自定义（手动填写）" />
                        <el-option
                            v-for="p in template_options"
                            :key="p.providerKey"
                            :value="p.providerKey"
                            :label="`${p.name} · ${p.protocol}`"
                        />
                    </el-select>
                    <div v-if="dlg_platform.form.template" class="tpl-hint">
                        已套用模板：协议与接口地址自动填入，可继续修改
                    </div>
                </el-form-item>
                <el-form-item label="展示名" required>
                    <el-input v-model="dlg_platform.form.name" maxlength="64" placeholder="用户在下拉里看到的名称" />
                </el-form-item>
                <el-form-item label="协议">
                    <el-select v-model="dlg_platform.form.protocol" style="width:100%">
                        <el-option value="openai" label="openai（OpenAI 兼容）" />
                        <el-option value="anthropic" label="anthropic（Claude 原生）" />
                    </el-select>
                </el-form-item>
                <el-form-item label="接口地址" required>
                    <el-input v-model="dlg_platform.form.baseUrl" placeholder="https://api.example.com/v1" />
                </el-form-item>
                <el-form-item label="模型 ID" required>
                    <el-input v-model="dlg_platform.form.modelId" placeholder="如 deepseek-chat" />
                </el-form-item>
                <el-form-item label="API 密钥" :required="!dlg_platform.id">
                    <el-input
                        v-model="dlg_platform.form.apiKey"
                        type="password"
                        show-password
                        :placeholder="dlg_platform.id ? '留空表示保留原密钥' : '必填'"
                    />
                </el-form-item>
                <el-form-item label="排序">
                    <el-input v-model="dlg_platform.form.sortOrder" placeholder="数字，小的在前" />
                </el-form-item>
                <el-form-item label="启用">
                    <el-switch v-model="dlg_platform.form.enabled" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_platform.show = false">取消</el-button>
                <el-button :loading="dlg_platform.testing" @click="test_form">连通测试</el-button>
                <el-button type="primary" :loading="dlg_platform.submitting" @click="save_platform">保存</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * AI 供应商与平台模型（/admin/ai-providers）
 * 供应商：GET/POST/PUT/DELETE /admin/ai-providers  字段 camelCase
 *        { providerKey, name, protocol, baseUrl, consoleUrl, modelDocUrl, enabled, sortOrder }
 * 平台模型：GET/POST/PUT/DELETE /admin/platform-models  + POST /admin/platform-models/test
 *        { name, protocol, baseUrl, modelId, apiKey?, enabled, sortOrder }
 *        test 返回 { ok, latencyMs, model, reply? , error?, hint? }
 */
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_admin } from '../../api/admin';

const providers = ref([]);
const platform_models = ref([]);
const busy = reactive({ providers: false, platform: false });
const testing_id = ref(0);
const test_result = ref(null);

/** 可选模板：供应商注册表（排除「自定义」占位） */
const template_options = computed(() =>
    (providers.value || []).filter((p) => p.providerKey !== 'custom')
);

/** 套用供应商模板：自动填协议与接口地址，展示名空着才带出 */
function apply_template(key) {
    const p = (providers.value || []).find((x) => x.providerKey === key);
    if (!p) return;
    dlg_platform.form.protocol = p.protocol || dlg_platform.form.protocol;
    if (p.baseUrl) dlg_platform.form.baseUrl = p.baseUrl;
    if (!String(dlg_platform.form.name || '').trim()) dlg_platform.form.name = p.name || '';
}

async function load_providers() {
    busy.providers = true;
    try { providers.value = (await api_admin.ai_providers()) || []; } catch (e) { /* 已提示 */ } finally { busy.providers = false; }
}
async function load_platform() {
    busy.platform = true;
    try { platform_models.value = (await api_admin.platform_models()) || []; } catch (e) { /* 已提示 */ } finally { busy.platform = false; }
}

/* ---------- 供应商 ---------- */
const dlg_provider = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_provider(row) {
    dlg_provider.id = row ? row.id : 0;
    dlg_provider.form = row
        ? {
            name: row.name || '', providerKey: row.providerKey || '', protocol: row.protocol || 'openai',
            baseUrl: row.baseUrl || '', consoleUrl: row.consoleUrl || '', modelDocUrl: row.modelDocUrl || '',
            sortOrder: String(row.sortOrder == null ? 0 : row.sortOrder), enabled: Number(row.enabled) === 1,
        }
        : {
            name: '', providerKey: '', protocol: 'openai',
            baseUrl: '', consoleUrl: '', modelDocUrl: '', sortOrder: '0', enabled: true,
        };
    dlg_provider.show = true;
}

async function save_provider() {
    const f = dlg_provider.form;
    if (!String(f.name || '').trim()) { ElMessage.warning('名称必填'); return; }
    if (!/^[a-z0-9_]{2,32}$/.test(String(f.providerKey || '').trim())) {
        ElMessage.warning('标识需 2-32 位小写字母/数字/下划线');
        return;
    }
    dlg_provider.submitting = true;
    try {
        const body = {
            providerKey: String(f.providerKey).trim(),
            name: String(f.name).trim(),
            protocol: f.protocol,
            baseUrl: f.baseUrl || '',
            consoleUrl: f.consoleUrl || '',
            modelDocUrl: f.modelDocUrl || '',
            enabled: f.enabled ? 1 : 0,
            sortOrder: Number(f.sortOrder) || 0,
        };
        if (dlg_provider.id) await api_admin.update_ai_provider(dlg_provider.id, body);
        else await api_admin.create_ai_provider(body);
        ElMessage.success('已保存');
        dlg_provider.show = false;
        await load_providers();
    } catch (e) { /* 已提示 */ } finally { dlg_provider.submitting = false; }
}

async function toggle_provider(row, v) {
    try {
        await api_admin.update_ai_provider(row.id, {
            providerKey: row.providerKey,
            name: row.name,
            protocol: row.protocol,
            baseUrl: row.baseUrl,
            consoleUrl: row.consoleUrl,
            modelDocUrl: row.modelDocUrl,
            enabled: v ? 1 : 0,
            sortOrder: row.sortOrder,
        });
        row.enabled = v ? 1 : 0;
        ElMessage.success(v ? '已启用' : '已停用');
    } catch (e) { await load_providers(); }
}

async function remove_provider(row) {
    try {
        await ElMessageBox.confirm(`确认删除供应商「${row.name}」？用户侧历史配置仍保留，但下拉不再出现。`, '删除确认', { type: 'warning' });
    } catch (e) { return; }
    try {
        await api_admin.delete_ai_provider(row.id);
        ElMessage.success('已删除');
        await load_providers();
    } catch (e) { /* 已提示 */ }
}

/* ---------- 平台模型 ---------- */
const dlg_platform = reactive({ show: false, id: 0, submitting: false, testing: false, form: {} });

function open_platform(row) {
    dlg_platform.id = row ? row.id : 0;
    dlg_platform.form = row
        ? {
            template: (providers.value || []).find((p) => p.baseUrl && p.baseUrl === row.baseUrl)?.providerKey || '',
            name: row.name || '', protocol: row.protocol || 'openai', baseUrl: row.baseUrl || '',
            modelId: row.modelId || '', apiKey: '',
            sortOrder: String(row.sortOrder == null ? 0 : row.sortOrder), enabled: Number(row.enabled) === 1,
        }
        : {
            template: '',
            name: '', protocol: 'openai', baseUrl: '', modelId: '', apiKey: '',
            sortOrder: '0', enabled: true,
        };
    dlg_platform.show = true;
}

async function save_platform() {
    const f = dlg_platform.form;
    if (!String(f.name || '').trim()) { ElMessage.warning('展示名必填'); return; }
    if (!/^https?:\/\//.test(String(f.baseUrl || ''))) { ElMessage.warning('接口地址需以 http(s):// 开头'); return; }
    if (!String(f.modelId || '').trim()) { ElMessage.warning('模型 ID 必填'); return; }
    if (!dlg_platform.id && !String(f.apiKey || '').trim()) { ElMessage.warning('新增必须填写 API 密钥'); return; }
    dlg_platform.submitting = true;
    try {
        const body = {
            name: String(f.name).trim(),
            protocol: f.protocol,
            baseUrl: String(f.baseUrl).trim(),
            modelId: String(f.modelId).trim(),
            enabled: f.enabled ? 1 : 0,
            sortOrder: Number(f.sortOrder) || 0,
        };
        if (String(f.apiKey || '').trim()) body.apiKey = String(f.apiKey).trim();
        if (dlg_platform.id) await api_admin.update_platform_model(dlg_platform.id, body);
        else await api_admin.create_platform_model(body);
        ElMessage.success('已保存');
        dlg_platform.show = false;
        await load_platform();
    } catch (e) { /* 已提示 */ } finally { dlg_platform.submitting = false; }
}

async function toggle_platform(row, v) {
    try {
        await api_admin.update_platform_model(row.id, {
            name: row.name, protocol: row.protocol, baseUrl: row.baseUrl,
            modelId: row.modelId, enabled: v ? 1 : 0, sortOrder: row.sortOrder,
        });
        row.enabled = v ? 1 : 0;
        ElMessage.success(v ? '已启用' : '已停用');
    } catch (e) { await load_platform(); }
}

async function remove_platform(row) {
    try {
        await ElMessageBox.confirm(`确认删除平台模型「${row.name}」？用户引用行会一并清除。`, '删除确认', { type: 'warning' });
    } catch (e) { return; }
    try {
        await api_admin.delete_platform_model(row.id);
        ElMessage.success('已删除');
        await load_platform();
    } catch (e) { /* 已提示 */ }
}

/** 已保存模型连通测试：只传 id，后端复用已存密钥 */
async function test_saved(row) {
    testing_id.value = row.id;
    test_result.value = null;
    try {
        test_result.value = await api_admin.test_platform_model({ id: row.id });
    } catch (e) { /* 已提示 */ } finally { testing_id.value = 0; }
}

/** 表单态连通测试：直接测当前填的值（编辑态密钥留空则后端回落原密钥） */
async function test_form() {
    const f = dlg_platform.form;
    dlg_platform.testing = true;
    test_result.value = null;
    try {
        const body = {
            protocol: f.protocol,
            baseUrl: String(f.baseUrl || '').trim(),
            modelId: String(f.modelId || '').trim(),
        };
        if (dlg_platform.id && !String(f.apiKey || '').trim()) body.id = dlg_platform.id;
        if (String(f.apiKey || '').trim()) body.apiKey = String(f.apiKey).trim();
        test_result.value = await api_admin.test_platform_model(body);
    } catch (e) { /* 已提示 */ } finally { dlg_platform.testing = false; }
}

onMounted(() => {
    load_providers();
    load_platform();
});
</script>

<style scoped>
.ai { max-width: 1180px; }
.page-head { margin-bottom: var(--sp-4); }
.page-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.page-sub { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.tpl-hint { margin-top: var(--sp-1); font-size: var(--text-xs); color: var(--brand-dark); line-height: var(--leading-xs); }

.panel {
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: var(--sp-4) var(--sp-4) var(--sp-4);
    margin-bottom: var(--sp-4);
}
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3); flex-wrap: wrap; }
.panel-head b { display: block; font-size: var(--text-sm); color: var(--ink); margin-bottom: var(--sp-1); }
.panel-ops { display: flex; gap: var(--sp-2); }
.muted { font-size: var(--text-xs); color: var(--ink-2); }
.mono { font-size: var(--text-xs); color: var(--ink-2); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.code { font-size: var(--text-xs); background: var(--brand-light); color: var(--brand-dark); padding: 1px var(--sp-2); border-radius: var(--radius-4); }
.link { display: inline-block; font-size: var(--text-xs); color: var(--brand-dark); text-decoration: none; margin-right: var(--sp-3); white-space: nowrap; }
.link:hover { text-decoration: underline; }

.test-box {
    margin-top: var(--sp-3);
    padding: var(--sp-3) var(--sp-3);
    border-radius: var(--radius-sm);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
}
.test-box.ok { background: #F0F9F2; border: 1px solid #CFE8D6; color: #2C7A4B; }
.test-box.bad { background: #FDF1F1; border: 1px solid #F3D3D4; color: #B4373B; }
.test-box b { font-weight: 700; }
.test-box .hint { width: 100%; font-size: var(--text-xs); opacity: .85; }

@media (max-width: 640px) {
    .panel { padding: var(--sp-3); }
    .panel-ops { width: 100%; }
    .panel-ops :deep(.el-button) { flex: 1; }
}
</style>
