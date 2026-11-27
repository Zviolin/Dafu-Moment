/**
 * 路由表（对齐原型 34 页口径）+ 登录守卫 + 管理员守卫
 * 找吃：/ /search /list /compare /map /canteen/:id /station/:id /dish/:id
 * 点评：/publish /circle /post/:id /post-publish
 * 记饮食：/checkin（每日签到）/footprint /journal/:id；商家打卡为食堂/档口/菜品页一键动作
 * AI：/ai /ai/mbti /ai/wheel /ai/plan /ai/profile
 * 我的：/me /collection /my-reviews /notifications /achievements /settings /tasks /drafts /follows /user/:id
 * 共建：/cobuild /menu-collect /vendor/apply /report
 * 宠物：/pet /pet-community
 */
import { createRouter, createWebHistory } from 'vue-router';
import {
    save_scroll, get_scroll,
    save_inner_scroll, get_inner_scroll, track_inner, snapshot_inner_scroll,
} from '../utils/page-cache';

const routes = [
    // ---- 找吃的 ----
    { path: '/', name: 'home', component: () => import('../views/home-view.vue') },
    // fullbleed：地图页要满屏铺开，移动端不套顶栏、不显示页脚（见 App.vue）
    { path: '/search', name: 'search', component: () => import('../views/search-view.vue'), meta: { fullbleed: true } },
    { path: '/list', name: 'list', component: () => import('../views/list-view.vue') },
    { path: '/compare', name: 'compare', component: () => import('../views/compare-view.vue') },
    // 独立榜单页已下线（榜单在首页 / 搜索弹窗内展示），旧链接回首页避免白屏
    { path: '/rank', redirect: '/' },
    // 旧「食堂档口导览图」已并入统一地图 /search，保留旧深链跳转（如 /map?focus=id）
    { path: '/map', redirect: (to) => ({ path: '/search', query: to.query }) },
    { path: '/canteen/:id', name: 'canteen', component: () => import('../views/canteen-detail-view.vue') },
    { path: '/station/:id', name: 'station', component: () => import('../views/station-detail-view.vue') },
    { path: '/dish/:id', name: 'dish', component: () => import('../views/dish-detail-view.vue') },
    // ---- 点评 ----
    { path: '/publish', name: 'publish', component: () => import('../views/publish-view.vue'), meta: { auth: true } },
    { path: '/circle', name: 'circle', component: () => import('../views/circle-view.vue') },
    { path: '/post/:id', name: 'post-detail', component: () => import('../views/post-detail-view.vue') },
    { path: '/post-publish', name: 'post-publish', component: () => import('../views/post-publish-view.vue'), meta: { auth: true } },
    // ---- 记饮食 ----
    { path: '/checkin', name: 'checkin', component: () => import('../views/checkin-view.vue'), meta: { auth: true } },
    // 打卡详情：动态引用块跳转落点（公开打卡任何人可看；仅自己可见的仅作者可看）
    { path: '/checkin/:id', name: 'checkin-detail', component: () => import('../views/checkin-detail-view.vue') },
    { path: '/footprint', name: 'footprint', component: () => import('../views/footprint-view.vue'), meta: { auth: true } },
    // 手账编辑器（r52）：/journal/edit 新建；/journal/:id 先匹配 edit 再匹配数字 id
    { path: '/journal/edit', name: 'journal-editor', component: () => import('../views/journal-editor-view.vue'), meta: { auth: true } },
    { path: '/journal/edit/:id', name: 'journal-editor-edit', component: () => import('../views/journal-editor-view.vue'), meta: { auth: true } },
    { path: '/journal/:id', name: 'journal-detail', component: () => import('../views/journal-detail-view.vue') },
    // ---- AI 助手 ----
    { path: '/ai', name: 'ai', component: () => import('../views/ai-view.vue'), meta: { hide_footer: true, hide_topbar_all: true } },
    { path: '/ai/mbti', name: 'mbti', component: () => import('../views/mbti-view.vue') },
    { path: '/ai/wheel', name: 'wheel', component: () => import('../views/wheel-view.vue') },
    { path: '/ai/plan', name: 'diet-plan', component: () => import('../views/diet-plan-view.vue') },
    { path: '/ai/profile', name: 'diet-profile', component: () => import('../views/diet-profile-view.vue'), meta: { auth: true } },
    // ---- 我的 ----
    { path: '/me', name: 'me', component: () => import('../views/me-view.vue'), meta: { auth: true, hide_topbar: true, hide_footer: true } },
    { path: '/collection', name: 'collection', component: () => import('../views/collection-view.vue'), meta: { auth: true } },
    { path: '/my-reviews', name: 'my-reviews', component: () => import('../views/my-reviews-view.vue'), meta: { auth: true } },
    { path: '/notifications', name: 'notifications', component: () => import('../views/notifications-view.vue'), meta: { auth: true } },
    { path: '/achievements', name: 'achievements', component: () => import('../views/achievements-view.vue'), meta: { auth: true } },
    { path: '/settings', name: 'settings', component: () => import('../views/settings-view.vue'), meta: { auth: true } },
    { path: '/tasks', name: 'tasks', component: () => import('../views/tasks-view.vue'), meta: { auth: true } },
    { path: '/drafts', name: 'drafts', component: () => import('../views/drafts-view.vue'), meta: { auth: true } },
    { path: '/follows', name: 'follows', component: () => import('../views/follows-view.vue'), meta: { auth: true } },
    { path: '/user/:id/follows', name: 'user-follows', component: () => import('../views/follows-view.vue'), meta: { auth: true } },
    { path: '/user/:id', name: 'user-profile', component: () => import('../views/user-profile-view.vue') },
    // ---- 内容共建（三套旧页合并为一个 /contribute，旧地址保留深链） ----
    { path: '/contribute', name: 'contribute', component: () => import('../views/contribute-view.vue'), meta: { auth: true } },
    { path: '/cobuild', redirect: (to) => ({ path: '/contribute', query: { ...to.query, type: to.query.type || 'point' } }) },
    { path: '/menu-collect', redirect: (to) => ({ path: '/contribute', query: { ...to.query, type: 'dish' } }) },
    { path: '/vendor/apply', redirect: (to) => ({ path: '/contribute', query: { ...to.query, type: 'vendor' } }) },
    { path: '/report', name: 'report', component: () => import('../views/report-view.vue'), meta: { auth: true } },
    // ---- 宠物 ----
    { path: '/pet', name: 'pet', component: () => import('../views/pet-view.vue'), meta: { auth: true, hide_footer: true } },
    { path: '/pet-community', name: 'pet-community', component: () => import('../views/pet-community-view.vue') },
    // ---- 登录 / 注册（守卫重定向与顶栏「登录 / 注册」入口统一落此页） ----
    { path: '/login', name: 'login', component: () => import('../views/login-view.vue') },
    // ---- 福大 CAS 回调页（r51，真实模式）：校方 302 回 service 时落在此处 ----
    { path: '/auth/fzu/callback', name: 'fzu-callback', component: () => import('../views/fzu-callback.vue') },
    // 福大统一身份认证 · 授权页（r51c，demo 模式）：与真实 CAS 跳转流程形态一致
    { path: '/auth/fzu/authorize', name: 'fzu-authorize', component: () => import('../views/fzu-authorize.vue') },
    // ---- 后台管理 /admin：D2 补齐 7 个页面（原文件因 .gitignore「admin/」误伤从未入库）----
    // 权限：meta.auth + meta.admin（守卫按 user.role === 1 拦），后端 /admin/* 另有 admin_required 二次校验；
    // 管理端为独立宽幅布局：App.vue 按 /admin 前缀隐藏前台顶栏/页脚/tabbar，头部与侧栏由 admin-layout 自管
    {
        path: '/admin',
        component: () => import('../views/admin/admin-layout.vue'),
        meta: { auth: true, admin: true },
        children: [
            { path: '', redirect: '/admin/dashboard' },
            { path: 'dashboard', name: 'admin-dashboard', component: () => import('../views/admin/dashboard-view.vue') },
            // 内容治理：原 audit / community / governance 三页合并为一个页面、五个标签。
            // 旧地址保留深链，跳到对应标签，管理员收藏的链接不会失效。
            { path: 'moderation', name: 'admin-moderation', component: () => import('../views/admin/moderation-view.vue') },
            { path: 'audit', redirect: { path: '/admin/moderation', query: { tab: 'audit' } } },
            { path: 'community', redirect: { path: '/admin/moderation', query: { tab: 'content' } } },
            { path: 'governance', redirect: { path: '/admin/moderation', query: { tab: 'reports' } } },
            { path: 'content', name: 'admin-content', component: () => import('../views/admin/content-view.vue') },
            { path: 'ai-providers', name: 'admin-ai-providers', component: () => import('../views/admin/ai-providers-view.vue') },
            { path: 'fzu-accounts', name: 'admin-fzu-accounts', component: () => import('../views/admin/fzu-accounts-view.vue') },
        ],
    },
];

/**
 * 返回后校正滚动：out-in 过渡结束的瞬间页面高度可能还没稳定（图片/瀑布流/异步列表撑开），
 * 浏览器会把滚动截断在当时的最大高度；这里按帧补滚，直到真正到位（最多 2 秒）。
 * 同时恢复该页内部的滚动容器（地图附近推荐抽屉、局部列表等）。
 * 一旦用户主动滚动/触摸/按键就立即放弃，避免和用户抢滚动。
 * @param {number} top 目标滚动位置
 * @param {string} full_path 目标路由（用于找回该页内部滚动容器的记忆）
 */
function restore_scroll(top, full_path) {
    const target = Math.max(0, Math.round(top) || 0);
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    window.addEventListener('wheel', cancel, { once: true, passive: true });
    window.addEventListener('touchstart', cancel, { once: true, passive: true });
    window.addEventListener('keydown', cancel, { once: true });
    const inner = get_inner_scroll(full_path);
    const start = performance.now();
    const tick = () => {
        if (cancelled) return;
        const reached = Math.abs(window.scrollY - target) <= 2;
        if (!reached) window.scrollTo(0, target);
        // 内部滚动容器逐个回写（keep-alive 复用同一批 DOM，元素引用仍有效）
        if (inner) {
            inner.forEach((v, el) => {
                if (el.isConnected && Math.abs(el.scrollTop - v) > 2) el.scrollTop = v;
            });
        }
        // 到位后再多盯 600ms（数据/图片继续撑高页面时位置不变即可收工）
        if ((reached && performance.now() - start > 600) || performance.now() - start > 2000) {
            window.removeEventListener('wheel', cancel);
            window.removeEventListener('touchstart', cancel);
            window.removeEventListener('keydown', cancel);
            return;
        }
        setTimeout(tick, 60);
    };
    tick();
}

/**
 * 一次性页面（详情 / 编辑器 / 登录 / 后台）：内容每次重新拉取，重新进入一律从顶部开始。
 * 其余（首页、地图、列表、社区、足迹、我的等）都是 keep-alive 缓存页，切回来要回到原状态。
 */
const ONE_SHOT = [
    '/canteen/', '/station/', '/dish/', '/post/', '/checkin/', '/journal/',
    '/publish', '/post-publish', '/login', '/auth/', '/admin',
];
const is_one_shot = (path) => ONE_SHOT.some((p) => path.startsWith(p));

const router = createRouter({
    history: createWebHistory(),
    routes,
    /**
     * 滚动位置策略：
     * 1) 后退/返回（savedPosition 存在）→ 还原离开前记录的精确位置；
     * 2) 底部 Tab / 顶部导航切回已访问过的缓存页 → 同样还原（组件没重建，状态本来就该保持）；
     * 3) 首次进入或进入一次性页面 → 等旧页淡出后回到顶部。
     * 不用 savedPosition 的数值：多图 + out-in 过渡场景下它会记到中间值（实测 600 → 146）。
     */
    scrollBehavior(to, from, savedPosition) {
        const remembered = get_scroll(to.fullPath);
        let top = null;
        if (savedPosition) {
            top = remembered !== null ? remembered : (savedPosition.top || 0);
        } else if (remembered !== null && !is_one_shot(to.path)) {
            top = remembered;
        }
        if (top !== null) {
            return new Promise((resolve) => {
                // 等 out-in 过渡（旧页 160ms 淡出）结束再滚，避免滚在正在卸载的旧页上
                setTimeout(() => {
                    resolve({ left: 0, top });
                    restore_scroll(top, to.fullPath);
                }, 200);
            });
        }
        // 前进到新页面：也要等旧页淡出后再回顶部。
        // 若立即回顶，旧列表页会在淡出的 160ms 里先「跳回顶部」再消失，视觉上就是一次闪烁。
        return new Promise((resolve) => {
            setTimeout(() => resolve({ left: 0, top: 0 }), 170);
        });
    },
});

/**
 * 页面内部滚动容器记录：scroll 不冒泡，用捕获阶段统一收口。
 * 排除文档本身（window 滚动由 beforeEach 里的 save_scroll 负责）。
 * 导航过渡期间暂停记录：旧页被 keep-alive 隐藏时浏览器会把 scrollTop 归零，
 * 若此时仍记录，会把真正的记忆覆盖成 0。
 */
let nav_pending = false;
let nav_seq = 0;
const release_pending = (seq) => { if (seq === nav_seq) nav_pending = false; };

document.addEventListener('scroll', (e) => {
    if (nav_pending) return;
    const el = e.target;
    if (!el || el.nodeType !== 1) return;
    if (el === document.scrollingElement || el === document.documentElement || el === document.body) return;
    track_inner(el);
    save_inner_scroll(router.currentRoute.value.fullPath, el, el.scrollTop);
}, { capture: true, passive: true });

// 守卫：登录 / 管理员
router.beforeEach(async (to, from) => {
    nav_pending = true;
    // 兜底解锁：重复导航到同一路由时不会触发 afterEach，避免记录一直暂停
    const seq = ++nav_seq;
    setTimeout(() => release_pending(seq), 1000);
    // 任何导航（含浏览器后退）都先记录当前页离开前的滚动位置，供返回时精确还原
    save_scroll(from.fullPath, window.scrollY);
    // 同步快照内部滚动容器（地图附近推荐、局部列表），补上 scroll 事件的异步时序漏洞
    snapshot_inner_scroll(from.fullPath);
    const token = localStorage.getItem('fk_token');
    const user = JSON.parse(localStorage.getItem('fk_user') || 'null');
    if (to.meta.auth && !token) {
        return { path: '/login', query: { redirect: to.fullPath } };
    }
    if (to.meta.admin && (!user || user.role !== 1)) {
        return { path: '/' };
    }
    // 进后台前按需注册表格 / 单选 / 图片三个组件（约 200 kB）：
    // 它们只有后台页面用，注册在入口会让所有前台访客为后台功能付流量。
    if (to.meta.admin) await ensure_admin_components();
    return true;
});

/** 后台组件是否已注册（只注册一次） */
let admin_components_ready = false;

/**
 * 按需注册后台专属组件
 *
 * 动态 import：这段代码只有在真正进 /admin 时才下载，前台首屏不含它。
 * 放在守卫里而不是 admin-layout 里，是因为布局组件渲染时 el-table 已经开始解析，
 * 晚一步注册会报「未知组件」。
 */
async function ensure_admin_components() {
    if (admin_components_ready) return;
    const [{ get_app }, { install_admin_components }] = await Promise.all([
        import('../plugins/app-ref'),
        import('../plugins/element-plus-admin'),
    ]);
    const app = get_app();
    if (app) {
        install_admin_components(app);
        admin_components_ready = true;
    }
}

router.afterEach(() => {
    // 等 out-in 过渡与隐藏布局完成后再恢复记录
    const seq = nav_seq;
    setTimeout(() => release_pending(seq), 420);
});

export default router;
