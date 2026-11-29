<template>
    <div class="fzu">
        <div class="page-head">
            <div>
                <h2>SSO 账号管理</h2>
                <p class="page-sub">
                    福大统一身份口令托管 · 首次登录自动建档并置「需改密」· 后台可重置为初始口令或指定新口令
                </p>
            </div>
        </div>

        <div class="stats">
            <div class="stat">
                <span>账号总数</span>
                <b>{{ total }}</b>
            </div>
            <div class="stat alert">
                <span>待本人改密</span>
                <b>{{ must_change_total }}</b>
            </div>
            <div class="stat">
                <span>初始口令</span>
                <b class="word">{{ initial_password || '（由后端配置）' }}</b>
            </div>
        </div>

        <div class="bar">
            <el-input
                v-model="keyword"
                size="small"
                class="search"
                placeholder="按学号 / 姓名 / 昵称搜索"
                clearable
                @keyup.enter="search"
                @clear="search"
            />
            <div class="bar-ops">
                <el-button size="small" @click="search" :loading="loading">搜索</el-button>
                <el-button size="small" @click="load" :loading="loading">刷新</el-button>
            </div>
        </div>

        <el-table :data="list" v-loading="loading" size="small" stripe>
            <el-table-column label="学号" width="122">
                <template #default="{ row }"><span class="uid">{{ row.uid }}</span></template>
            </el-table-column>
            <el-table-column prop="name" label="姓名（演示桩映射）" min-width="140" />
            <el-table-column label="绑定平台账号" min-width="170">
                <template #default="{ row }">
                    <span v-if="row.user_id">
                        {{ row.nickname || row.username }}
                        <span class="muted">（#{{ row.user_id }} · {{ row.username }}）</span>
                    </span>
                    <span v-else class="muted">未绑定</span>
                </template>
            </el-table-column>
            <el-table-column label="需改密" width="88">
                <template #default="{ row }">
                    <el-tag size="small" :type="row.must_change ? 'warning' : 'success'" effect="plain">
                        {{ row.must_change ? '待改密' : '已改密' }}
                    </el-tag>
                </template>
            </el-table-column>
            <el-table-column label="最近登录" width="140">
                <template #default="{ row }">
                    <span class="mono">{{ row.last_login_at ? fmt_time(row.last_login_at) : '从未登录' }}</span>
                </template>
            </el-table-column>
            <el-table-column label="建档时间" width="140">
                <template #default="{ row }"><span class="mono">{{ fmt_time(row.created_at) }}</span></template>
            </el-table-column>
            <el-table-column label="操作" width="100" fixed="right">
                <template #default="{ row }">
                    <el-button link type="primary" size="small" @click="open_reset(row)">重置口令</el-button>
                </template>
            </el-table-column>
        </el-table>

        <div v-if="total > size" class="pager">
            <el-pagination
                layout="total, prev, pager, next"
                :current-page="page"
                :page-size="size"
                :total="total"
                background
                @current-change="on_page"
            />
        </div>

        <!-- 重置口令弹窗 -->
        <el-dialog v-model="dialog.show" title="重置统一身份口令" width="440px">
            <p class="dlg-tip">
                账号 <b>{{ dialog.uid }}</b>{{ dialog.name ? ' · ' + dialog.name : '' }}。
                留空表示重置为统一初始口令；重置后该账号被标记「需改密」，下次登录必须自行修改。
            </p>
            <el-input
                v-model="dialog.password"
                type="password"
                show-password
                :placeholder="initial_password ? `留空 = 重置为初始口令 ${initial_password}` : '留空 = 重置为统一初始口令'"
            />
            <p class="dlg-note">指定新口令需满足最少长度要求（后端校验，过短会拒绝）。</p>
            <template #footer>
                <el-button @click="dialog.show = false">取消</el-button>
                <el-button type="primary" :loading="dialog.submitting" @click="do_reset">确认重置</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * SSO 账号管理（/admin/fzu-accounts）
 * 契约：GET /admin/fzu-accounts?keyword=&page=&size=
 *        → { list:[{uid,name,must_change,user_id,username,nickname,last_login_at,created_at}],
 *            total, must_change_total, page, size }
 *      PUT /admin/fzu-accounts/:uid/password { newPassword }  （留空 = 重置为统一初始口令）
 *        → { uid, reset_to_initial, must_change }
 */
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api_admin } from '../../api/admin';

const list = ref([]);
const total = ref(0);
const must_change_total = ref(0);
const page = ref(1);
const size = ref(20);
const keyword = ref('');
const loading = ref(false);
/** 初始口令仅用于文案提示；后端未下发时留空，由占位文案兜底 */
const initial_password = ref('');

const dialog = reactive({ show: false, uid: '', name: '', password: '', submitting: false });

function fmt_time(v) {
    if (!v) return '';
    return String(v).replace('T', ' ').slice(0, 16);
}

async function load() {
    loading.value = true;
    try {
        const data = await api_admin.fzu_accounts({
            keyword: keyword.value.trim(),
            page: page.value,
            size: size.value,
        });
        list.value = data.list || [];
        total.value = Number(data.total) || 0;
        must_change_total.value = Number(data.must_change_total) || 0;
        // 末页被清空时回退
        if (!list.value.length && page.value > 1 && total.value > 0) {
            page.value = Math.max(1, Math.ceil(total.value / size.value));
            await load();
        }
    } catch (e) { /* 拦截器已提示 */ } finally {
        loading.value = false;
    }
}

function search() {
    page.value = 1;
    load();
}

function on_page(p) {
    page.value = p;
    load();
}

function open_reset(row) {
    dialog.uid = row.uid;
    dialog.name = row.name || '';
    dialog.password = '';
    dialog.show = true;
}

async function do_reset() {
    dialog.submitting = true;
    try {
        const res = await api_admin.reset_fzu_password(dialog.uid, dialog.password.trim());
        ElMessage.success(
            res && res.reset_to_initial
                ? `已重置为统一初始口令${initial_password.value ? '：' + initial_password.value : ''}`
                : '已重置为指定新口令'
        );
        dialog.show = false;
        await load();
    } catch (e) { /* 拦截器已提示 */ } finally {
        dialog.submitting = false;
    }
}

onMounted(load);
</script>

<style scoped>
.fzu { width: 100%; }
.page-head { margin-bottom: var(--sp-4); }
.page-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.page-sub { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }

.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-3); margin-bottom: var(--sp-3); }
.stat {
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: var(--sp-3) var(--sp-4);
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
}
.stat span { font-size: var(--text-xs); color: var(--ink-2); }
.stat b { font-size: var(--text-xl); font-weight: 800; color: var(--ink); line-height: var(--leading-xl); }
.stat.alert { border-color: #F3D9BC; background: #FFFBF2; }
.stat.alert b { color: var(--brand-dark); }
.stat b.word { font-size: var(--text-base); letter-spacing: 1px; }

.bar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3); flex-wrap: wrap; }
.bar-ops { display: flex; gap: var(--sp-2); margin-left: auto; }
.search { width: 280px; }

.uid { font-size: var(--text-xs); font-weight: 700; color: var(--ink); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.mono { font-size: var(--text-xs); color: var(--ink-2); font-variant-numeric: tabular-nums; }
.muted { font-size: var(--text-xs); color: var(--ink-2); }
.pager { display: flex; justify-content: flex-end; margin-top: var(--sp-4); }

.dlg-tip { margin: 0 0 var(--sp-3); font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.dlg-tip b { color: var(--ink); }
.dlg-note { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); }

@media (max-width: 760px) {
    .stats { grid-template-columns: 1fr; }
    .search { width: 100%; }
    .bar-ops { width: 100%; }
    .bar-ops :deep(.el-button) { flex: 1; }
}
</style>
