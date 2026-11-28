<template>
    <div class="admin-shell">
        <!-- 后台专用头部：前台顶栏/页脚已由 App.vue 按 /admin 路由隐藏，此处自管 -->
        <header class="admin-head">
            <div class="admin-head-inner">
                <div class="brand">
                    <b>大福食刻</b>
                    <span class="tag">管理后台</span>
                </div>
                <div class="head-right">
                    <a class="back-front" @click="go_front">返回前台</a>
                    <span class="who">{{ nickname }}</span>
                    <el-button size="small" @click="on_logout">退出登录</el-button>
                </div>
            </div>
        </header>

        <div class="admin-body">
            <!-- 桌面端左侧栏固定展开；≤900px 折叠为顶部横向滑动导航 -->
            <aside class="admin-side">
                <router-link
                    v-for="m in menus"
                    :key="m.path"
                    :to="m.path"
                    class="side-item"
                    active-class="on"
                >{{ m.label }}</router-link>
            </aside>

            <main class="admin-main">
                <div class="admin-content">
                    <router-view v-slot="{ Component }">
                        <!-- 只让右侧内容区做轻量横向过渡：头部/侧栏固定不动，不做整页淡出 -->
                        <transition name="admin-panel" mode="out-in">
                            <component :is="Component" :key="$route.path" />
                        </transition>
                    </router-view>
                </div>
            </main>
        </div>
    </div>
</template>

<script setup>
/**
 * 管理后台外壳（/admin）
 * 5 个功能域：数据看板 / 内容治理 / 内容维护 / AI 供应商 / SSO 账号
 * （内容治理 = 原「评价审核 / 社区内容 / 社区治理」三页合并，见 moderation-view.vue）
 * 权限：路由 meta.admin + 后端 admin_required 双层校验（守卫见 router/index.js）
 */
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { useAuthStore } from '../../stores/auth';

const router = useRouter();
const auth = useAuthStore();

const menus = [
    { path: '/admin/dashboard', label: '数据看板' },
    { path: '/admin/moderation', label: '内容治理' },
    { path: '/admin/content', label: '内容维护' },
    { path: '/admin/ai-providers', label: 'AI 供应商' },
    { path: '/admin/fzu-accounts', label: 'SSO 账号' },
];

const nickname = computed(() => (auth.user && (auth.user.nickname || auth.user.username)) || '管理员');

function go_front() {
    router.push('/');
}

async function on_logout() {
    try {
        await ElMessageBox.confirm('确认退出登录？', '提示', { type: 'warning', confirmButtonText: '退出', cancelButtonText: '取消' });
        auth.logout();
        router.push('/login');
    } catch (e) { /* 取消 */ }
}
</script>

<style scoped>
.admin-shell {
    min-height: 100vh;
    background: var(--page);
    display: flex;
    flex-direction: column;
}

/* ---------- 头部 ---------- */
.admin-head {
    flex: none;
    background: linear-gradient(180deg, rgba(255, 253, 245, .94), rgba(250, 244, 227, .8));
    -webkit-backdrop-filter: saturate(180%) blur(18px);
    backdrop-filter: saturate(180%) blur(18px);
    border-bottom: 1px solid var(--glass-line);
    box-shadow: 0 6px 24px rgba(140, 110, 60, .06);
    position: sticky;
    top: 0;
    z-index: 20;
}
/* 头部内容限宽居中：与内容区同宽（1180），两端再留 24px，避免贴屏幕边缘 */
.admin-head-inner {
    height: 56px;
    width: calc(100% - 32px);
    max-width: 1180px;
    margin: 0 auto;
    padding: 0 var(--sp-5);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-4);
}
.brand { display: flex; align-items: center; gap: var(--sp-3); }
.brand b { font-size: var(--text-base); font-weight: 800; color: var(--ink); letter-spacing: .5px; }
.brand .tag {
    font-size: var(--text-xs);
    color: var(--brand-dark);
    background: var(--brand-light);
    border-radius: var(--radius-4);
    padding: var(--sp-hair) var(--sp-2);
    font-weight: 700;
}
.head-right { display: flex; align-items: center; gap: var(--sp-4); }
.back-front {
    font-size: var(--text-xs);
    color: var(--ink-2);
    cursor: pointer;
    transition: color var(--dur-fast);
}
.back-front:hover { color: var(--brand); }
.who { font-size: var(--text-xs); color: var(--ink); font-weight: 600; }

/* ---------- 主体 ---------- */
.admin-body {
    flex: 1;
    width: calc(100% - 32px);
    max-width: 1320px;
    margin: 0 auto;
    display: flex;
    align-items: stretch;
    min-height: 0;
}

/* ---------- 侧栏 ---------- */
.admin-side {
    width: 168px;
    flex: none;
    padding: var(--sp-4) var(--sp-3);
    background: rgba(255, 253, 245, .74);
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    backdrop-filter: blur(16px) saturate(160%);
    border-right: 1px solid var(--glass-line);
    display: flex;
    flex-direction: column;
    gap: var(--sp-hair);
    position: sticky;
    top: 56px;
    align-self: flex-start;
    max-height: calc(100vh - 56px);
    overflow-y: auto;
    overflow-x: hidden;
}
.side-item {
    display: block;
    padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--ink-2);
    text-decoration: none;
    border-radius: var(--radius-12);
    cursor: pointer;
    transition: background var(--dur-base) var(--ease-soft),
                color var(--dur-base) var(--ease-soft),
                transform var(--dur-base) var(--ease-soft),
                box-shadow var(--dur-base) var(--ease-soft);
    white-space: nowrap;
}
.side-item:hover { background: rgba(251, 243, 220, .82); color: var(--brand-dark); transform: translateX(2px); }
.side-item.on {
    background: var(--brand-light);
    color: var(--brand-dark);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .9), 0 6px 16px rgba(140, 110, 60, .1);
}
@media (max-width: 900px) {
    .side-item:hover { transform: none; }
}

/* ---------- 内容区：限宽居中，贴紧侧栏 ---------- */
.admin-main {
    flex: 1;
    min-width: 0;
    padding: var(--sp-5) var(--sp-4) var(--sp-7) var(--sp-3);
    display: flex;
    justify-content: center;
}
.admin-content {
    width: 100%;
    max-width: 1180px;
    min-width: 0;
}

/* ---------- 内容区过渡：只做淡出淡入，不做位移 ----------
 * 后台切换菜单时，头部与侧栏固定；旧页快速淡出、新页淡入，
 * 不做整页淡出，也不加横向位移，保持克制。
 */
.admin-panel-enter-active {
    transition: opacity var(--dur-fast) var(--ease-out);
}
.admin-panel-leave-active {
    transition: opacity var(--dur-fast) var(--ease-out);
}
.admin-panel-enter-from,
.admin-panel-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
    .admin-panel-enter-active, .admin-panel-leave-active { transition: none; }
    .admin-panel-enter-from, .admin-panel-leave-to { opacity: 1; }
}

/* ---------- 移动端：侧栏转横向导航 ---------- */
@media (max-width: 900px) {
    .admin-head-inner { height: 52px; width: 100%; padding: 0 var(--sp-4); }
    .brand b { font-size: var(--text-sm); }
    .brand .tag { display: none; }
    .head-right { gap: var(--sp-3); }
    .who { display: none; }
    .admin-body { width: 100%; max-width: none; flex-direction: column; }
    .admin-side {
        width: 100%;
        flex-direction: row;
        gap: var(--sp-2);
        padding: var(--sp-2) var(--sp-4);
        border-right: none;
        border-bottom: 1px solid var(--line);
        overflow-x: auto;
        overflow-y: hidden;
        position: sticky;
        top: 52px;
        max-height: none;
        z-index: 15;
    }
    .admin-side .side-item { padding: var(--sp-2) var(--sp-3); font-size: var(--text-xs); flex: none; }
    .admin-main { padding: var(--sp-3) var(--sp-4) var(--sp-6); }
    .admin-content { max-width: none; }
}
</style>
