<template>
    <el-config-provider :message="MESSAGE_CONFIG">
    <div class="app-shell" :class="{ wide: is_admin_route, fullbleed: is_fullbleed }">
        <!-- 顶部导航（4.5 轮改版·11-02 会议去 Logo；十四批按需求方澄清恢复顶部搜索框——
             顶栏白边保留一个搜索入口，点击进地图搜索页；移动端顶栏 = 搜索框 + 右侧铃铛头像；
             管理后台（/admin）隐藏前台顶栏，由 admin-layout 自管后台专用头部 -->
        <transition name="chrome">
            <header v-if="show_topbar" class="topbar">
            <div class="topbar-inner">
                <!-- 消息位（铃铛）：拆成独立元素，移动端排到最左；桌面端用 order 放回头像旁 -->
                <div class="msg-slot" :class="{ 'not-login': !auth.is_login }">
                    <template v-if="auth.is_login">
                        <el-badge :value="unread" :hidden="unread === 0" @click="open_notify">
                            <el-icon :size="20" class="bell"><Bell /></el-icon>
                        </el-badge>
                    </template>
                    <span v-else class="msg-slot-ph"></span>
                </div>
                <div class="search-box" @click="open_search">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B0A18A" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                    <!-- 搜索结果页：顶栏直接展示当前关键词（页内不再重复一个搜索框） -->
                    <span v-if="topbar_kw" class="search-placeholder kw">{{ topbar_kw }}</span>
                    <span v-else class="search-placeholder">搜食堂、档口、菜品<span class="ph-tip">，如「闽菜」</span></span>
                </div>
                <nav class="nav-links">
                    <!-- 首页入口：桌面端原先没有回到首页的导航项（只能靠浏览器返回/点头像），补齐 -->
                    <router-link to="/" class="home-link">首页</router-link>
                    <router-link to="/search">地图</router-link>
                    <router-link to="/circle">社区</router-link>
                    <!-- AI 助手入口统一走右下角悬浮包子（桌面/移动一致），顶栏不再单列一项 -->
                    <!-- r94 导航收敛：「写点评」下沉到社区页内（点评才是它的归属场景），
                         「我的」归入右上角头像下拉（与「我的档案」同目标），顶栏只留内容型导航。
                         两个入口都不再丢失：写点评 = 社区页内按钮；我的 = 头像下拉「我的档案」。 -->
                </nav>
                <div class="user-zone" :class="{ 'not-login': !auth.is_login }">
                    <template v-if="auth.is_login">
                        <el-dropdown @command="on_user_cmd">
                            <span class="user-chip">
                                <user-avatar :user="auth.user" :size="28" />
                                <span class="nick">{{ auth.user.nickname }}</span>
                            </span>
                            <template #dropdown>
                                <el-dropdown-menu>
                                    <!-- 「我的档案」= 个人中心 /me；「我的主页」= 本人公开主页 /user/:id（与移动端底部「我的」Tab 同目标） -->
                                    <el-dropdown-item command="me">我的档案</el-dropdown-item>
                                    <el-dropdown-item command="home">我的主页</el-dropdown-item>
                                    <el-dropdown-item v-if="auth.is_admin" command="admin">管理后台</el-dropdown-item>
                                    <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
                                </el-dropdown-menu>
                            </template>
                        </el-dropdown>
                    </template>
                    <template v-else>
                        <router-link to="/login" class="login-btn">登录 / 注册</router-link>
                    </template>
                </div>
            </div>
            </header>
        </transition>

        <main class="app-main" :class="{ fullbleed: is_fullbleed }">
            <router-view v-slot="{ Component }">
                <transition name="route" mode="out-in">
                    <!-- 返回保持原状态：列表/聚合/表单页全部缓存，返回时标签、筛选、滚动位置都不重置；
                         详情页与登录/后台不缓存（数据变化频繁，重新进入应取最新） -->
                    <keep-alive :max="30" :exclude="NO_CACHE">
                        <component :is="Component" :key="view_key" />
                    </keep-alive>
                </transition>
            </router-view>
        </main>

        <!-- 页脚：一行淡色签名（后台不显示，后台有自管头部与侧栏布局；满屏地图页也不显示，避免挤压地图高度） -->
        <transition name="chrome">
            <footer v-if="!is_admin_route && !is_fullbleed && !route.meta.hide_footer" class="footer">
                <span><b>大福食刻</b> · 「知食份子」出品 · 纯内容平台，不做交易</span>
            </footer>
        </transition>

        <!-- 移动端底部导航（对齐原型：通栏卡面 + 素材线稿图标 + 1px 上描边） -->
        <nav class="tabbar">
            <router-link to="/" class="tab" :class="{ on: is_tab('/') }">
                <img src="/assets/icons/tab-home.png" alt="首页"><span>首页</span>
            </router-link>
            <router-link to="/search" class="tab" :class="{ on: is_tab('/search') || is_tab('/list') }">
                <img src="/assets/icons/tab-find.png" alt="地图"><span>地图</span>
            </router-link>
            <router-link to="/circle" class="tab" :class="{ on: is_tab('/circle') || is_tab('/post') }">
                <img src="/assets/icons/tab-circle.png" alt="社区"><span>社区</span>
            </router-link>
            <!-- 4.5 轮改版：AI 助手不再占底部 tab（全局悬浮小包子入口已覆盖），底部导航精简至四个 -->
            <a class="tab" :class="{ on: is_tab('/me') }" @click="go_me">
                <img src="/assets/icons/tab-me.png" alt="我的"><span>我的</span>
            </a>
        </nav>

        <!-- 通知抽屉 -->
        <el-drawer v-model="notify_open" title="通知" size="380px">
            <div v-if="notifications.length === 0" class="empty-tip">暂无通知</div>
            <div v-for="n in notifications" :key="n.id" class="notify-item">
                <div class="notify-title">
                    <span>{{ n.title }}</span>
                    <span class="notify-time">{{ time_ago(n.created_at) }}</span>
                </div>
                <div class="notify-content">{{ n.content }}</div>
            </div>
        </el-drawer>

        <!-- 全局悬浮 AI 助手快捷入口（小包子，可拖动，点击跳 /ai）。
             默认贴在底部导航栏上方；拖动范围除底部导航栏外不限（地图页可放到列表上方任意位置）。
             管理后台（/admin）不挂：后台是独立宽幅布局，悬浮位会压住左侧导航首屏。
             /ai 与 /pet 不挂：两页都有自己的陪聊入口，且 /pet 底部快捷按钮会被悬浮位压住 -->
        <FloatingAiButton v-if="!is_admin_route && route.path !== '/ai' && route.path !== '/pet'" :look_src="float_look" />

        <!-- 全站统一搜索弹窗：所有搜索入口（顶栏/地图页/结果页/导览图）都调起这一个窗口 -->
        <SearchDialog />
    </div>
    </el-config-provider>
</template>

<script setup>
/**
 * App 壳：顶部导航 + 通知抽屉 + 全局布局
 * 视觉对齐原型定稿：卡面通栏 / 淡描边 / 琥珀强调 / 底部五 Tab 素材线稿图标
 *
 * r60 注意：<transition mode="out-in"> 要求每个路由页组件「只有一个元素根」。
 * 页面模板若在根元素之前写 HTML 注释（或出现多根标签），开发态组件根会变成 Fragment，
 * 离开该页时 out-in 会永久卡在占位注释上——表现为「从菜品 / 食堂 / 档口详情返回首页一片空白」。
 * 新增页面请把说明注释写在根元素内部，不要写在根元素之前。
 */
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { Bell } from '@element-plus/icons-vue';
import { useAuthStore } from './stores/auth';
import { api_notification, api_pet } from './api';
import UserAvatar from './components/user-avatar.vue';
import FloatingAiButton from './components/floating-ai-button.vue';
import SearchDialog from './components/search-dialog.vue';
import { useSearchStore } from './stores/search';
import { time_ago } from './utils/format';
import { page_version } from './utils/page-cache';
import { PET_LOOK_EVENT, mask_dress } from './utils/pet-look';
import { pet_look_src } from './utils/pet-face';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();

/**
 * 全站轻提示统一配置：
 * - offset 让到顶栏/页面标题之下；
 * - grouping 合并短时间内的相同文案（避免接口拦截器与页面 catch 各弹一次）；
 * - max 限制同屏条数，超出不再排队。
 * Element Plus 的 message 配置是模块级全局的，所以页面里的 ElMessage 调用同样生效。
 */
const MESSAGE_CONFIG = { offset: 128, grouping: true, max: 4 };

/**
 * 不进入 keep-alive 的页面：
 * - 各详情页（内容随时会被点评/编辑改变，重新进入应拉最新）
 * - 登录/认证页与后台布局（一次性流程，缓存无意义且可能带旧登录态）
 * 其余列表/聚合/表单页缓存，保证任何「返回」都回到跳转前的标签、筛选与滚动位置。
 * 注意：<script setup> 组件的 name 取文件名（kebab-case），列表必须与文件名一致，
 * 写成 PascalCase 会全部匹配失败（曾导致详情页被误缓存）。
 */
const NO_CACHE = [
    'canteen-detail-view', 'station-detail-view', 'dish-detail-view',
    'post-detail-view', 'checkin-detail-view', 'journal-detail-view',
    'journal-editor-view', 'publish-view', 'post-publish-view',
    'login-view', 'fzu-callback', 'fzu-authorize', 'admin-layout',
];

const notify_open = ref(false);

/**
 * keep-alive 的缓存 key：路径 + 缓存版本（写操作后可让指定列表失效重建）
 *
 * 后台是嵌套路由（/admin 下挂 7 个子页），key 必须固定到布局层 /admin：
 * 否则子页切换时 fullPath 变化会让整个 admin-layout（含头部/侧栏）重建，
 * 触发全局 route 过渡 = 整页淡出淡入。内容区过渡由 admin-layout 内部负责。
 */
const view_key = computed(() => {
    const base = route.path.startsWith('/admin') ? '/admin' : route.fullPath;
    return `${base}#${page_version(base)}`;
});
const notifications = ref([]);
const unread = ref(0);
const search_store = useSearchStore();

/** 悬浮 AI 入口跟随福宝当前形象：有装扮用装扮图，否则用初始形象 base.png */
const float_look = ref('');
async function load_float_look() {
    if (!auth.is_login) { float_look.value = ''; return; }
    try {
        const d = await api_pet.state();
        float_look.value = pet_look_src({ ...d, dress_id: mask_dress(d.dress_id) });
    } catch { /* 接口异常时保留默认包子素材 */ }
}
// 登录态变化：登录后拉形象，退出后回默认素材
watch(() => auth.is_login, () => load_float_look());

/** 管理后台路由：桌面端不套「手机机身」外壳，保持宽幅全屏布局 */
const is_admin_route = computed(() => route.path.startsWith('/admin'));

/**
 * 满屏页（当前只有地图页 /search）：移动端不套顶栏、不显示页脚，地图铺满整个视口。
 * 离开满屏页时延迟 170ms 再撤销：旧页先按 route-leave（160ms）淡出，
 * 顶栏/页脚随后淡入，避免「地图搜索框与顶部栏同一瞬间出现」以及淡出过程中重排。
 */
const is_fullbleed = ref(!!route.meta.fullbleed);
let fullbleed_timer = null;
watch(
    () => !!route.meta.fullbleed,
    (v) => {
        if (fullbleed_timer) { clearTimeout(fullbleed_timer); fullbleed_timer = null; }
        if (v) { is_fullbleed.value = true; return; }
        fullbleed_timer = setTimeout(() => {
            fullbleed_timer = null;
            if (!route.meta.fullbleed) is_fullbleed.value = false;
        }, 170);
    }
);

/** 移动端判断：满屏地图页在移动端要隐藏前台顶栏（桌面端顶栏常驻） */
const is_mobile = ref(window.matchMedia('(max-width: 768px)').matches);
const mq_mobile = window.matchMedia('(max-width: 768px)');
function on_mq_change(e) { is_mobile.value = e.matches; }

/** 顶栏显示条件：后台不显示；移动端满屏页不显示；移动端「我的」按需求隐藏（桌面仍保留导航）。
 *  用 v-if 而不是纯 CSS display:none，才能让顶栏走 chrome 淡入过渡，
 *  否则从地图返回时顶栏会「啪」地瞬间出现。 */
const show_topbar = computed(() => !is_admin_route.value
    && !route.meta.hide_topbar_all
    && !(route.meta.hide_topbar && is_mobile.value)
    && !(is_fullbleed.value && is_mobile.value));

/**
 * 底部导航选中态（首页精确匹配，其余前缀匹配）
 * @param {string} p
 */
function is_tab(p) {
    return p === '/' ? route.path === '/' : route.path.startsWith(p);
}

/**
 * 打开全站统一搜索弹窗（顶部搜索框点击）
 * 各页面搜索入口统一走 search store，不再各做一个内联输入框。
 * 搜索结果页的当前关键词由顶栏直接展示，点击弹窗时预填该词。
 */
const topbar_kw = computed(() => (route.path === '/search' ? String(route.query.q || '').trim() : ''));

function open_search() {
    search_store.open(topbar_kw.value);
}

/**
 * 底部「我的」入口（未登录去登录）
 */
function go_me() {
    if (!auth.is_login) {
        router.push({ path: '/login', query: { redirect: '/me' } });
        return;
    }
    router.push('/me');
}

/**
 * 打开通知抽屉并拉取
 */
async function open_notify() {
    notify_open.value = true;
    const data = await api_notification.mine();
    notifications.value = data.list;
    unread.value = data.unread;
    if (data.unread > 0) await api_notification.read_all();
}

/**
 * 用户菜单指令
 * @param {string} cmd
 */
function on_user_cmd(cmd) {
    // 「我的档案」：跳个人中心（/me），与移动端底部「我的」Tab 目标一致
    if (cmd === 'me') router.push('/me');
    // 「我的主页」：本人公开主页（/user/:id）；无 id 时回落到「我的」
    else if (cmd === 'home') router.push(auth.user?.id ? `/user/${auth.user.id}` : '/me');
    else if (cmd === 'admin') router.push('/admin');
    else if (cmd === 'logout') {
        auth.logout();
        router.push('/');
    }
}

/**
 * 指针跟随高光：参考 CNCC 站点的 pointer-glow 做法，把视口坐标挂到根节点，
 * 供 .mac-card 的局部反光使用；不改变任何主题色，只增强玻璃层次。
 */
function on_pointer_move(e) {
    const el = document.documentElement;
    el.style.setProperty('--pointer-x', `${Math.round((e.clientX / window.innerWidth) * 100)}%`);
    el.style.setProperty('--pointer-y', `${Math.round((e.clientY / window.innerHeight) * 100)}%`);
}

onMounted(async () => {
    window.addEventListener('pointermove', on_pointer_move, { passive: true });
    window.addEventListener(PET_LOOK_EVENT, load_float_look);
    mq_mobile.addEventListener('change', on_mq_change);
    load_float_look();
    if (auth.is_login) {
        try {
            const data = await api_notification.mine();
            unread.value = data.unread;
        } catch { /* 静默 */ }
    }
});

onBeforeUnmount(() => {
    window.removeEventListener('pointermove', on_pointer_move);
    window.removeEventListener(PET_LOOK_EVENT, load_float_look);
    mq_mobile.removeEventListener('change', on_mq_change);
    if (fullbleed_timer) { clearTimeout(fullbleed_timer); fullbleed_timer = null; }
});
</script>

<style scoped>
.app-shell { min-height: 100vh; display: flex; flex-direction: column; }
/* 顶栏：macOS 毛玻璃通栏（暖纸配色不换，换的是材质与层次） */
.topbar {
    background: linear-gradient(180deg, rgba(255, 253, 245, .92), rgba(250, 244, 227, .78));
    -webkit-backdrop-filter: saturate(180%) blur(18px);
    backdrop-filter: saturate(180%) blur(18px);
    border-bottom: 1px solid var(--glass-line);
    box-shadow: 0 6px 24px rgba(140, 110, 60, .06);
    position: sticky; top: 0; z-index: 100;
}
.topbar-inner {
    max-width: 1080px; margin: 0 auto; padding: var(--sp-4) var(--sp-4);
    display: flex; align-items: center; gap: var(--sp-4);
    /* r94-d：整组居中。原先靠 .nav-links 的 margin-left:auto 把导航顶到最右，
       搜索框（420）与导航之间空出 219px 无内容白带，桌面端显得顶栏「左右断开」。
       改为整组居中：内容自然收拢到中心，两侧留白对称。 */
    justify-content: center;
}
/* 消息位：桌面端排在头像前；移动端用 order 移到最左 */
.msg-slot { display: flex; align-items: center; flex-shrink: 0; order: 3; }
.msg-slot-ph { display: inline-block; width: 19px; height: 19px; }
/* 搜索框：微圆角玻璃槽 + 内高光，hover 上浮（参考站 .field / .glass 质感）
   r94-d：flex:1 → 0 1 420px —— 不再吸满剩余空间，否则整组被拉散、导航又被推到右边 */
.search-box {
    order: 1;
    flex: 0 1 420px; max-width: 420px; min-width: 0; display: flex; align-items: center; gap: var(--sp-2);
    background: rgba(255, 253, 245, .72); border: 1px solid var(--glass-line);
    border-radius: var(--radius-12); padding: var(--sp-2) var(--sp-4);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .92), 0 4px 14px rgba(140, 110, 60, .08);
    color: var(--ink-2); cursor: pointer; font-size: var(--text-xs);
    transition: background var(--dur-base) var(--ease-soft),
                box-shadow var(--dur-base) var(--ease-soft),
                transform var(--dur-base) var(--ease-soft);
}
.search-box:hover {
    background: rgba(245, 232, 204, .82);
    transform: translateY(-1px);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .96), 0 10px 24px rgba(140, 110, 60, .12);
}
.search-placeholder { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 搜索结果页展示当前关键词：加深字重，与占位文案区分 */
.search-placeholder.kw { color: var(--ink); font-weight: 700; }
/* 导航：分段控件感（选中软底 +  hover 微抬），不改文字与路由
   flex-shrink:0 —— 顶栏压缩优先级固定为「先缩搜索框，再缩文案，绝不动导航项」，
   否则中间宽度下最后一项（写点评）会被压窄/挤出可视区，看起来像"按钮消失了" */
.nav-links {
    order: 2; display: flex; gap: var(--sp-1);
    font-size: var(--text-sm); font-weight: 600; flex-shrink: 0;
    /* r94-d：去掉 margin-left:auto —— 它会吃掉全部剩余空间，把导航顶到最右、
       在搜索框与导航之间留出上百 px 无内容白带（1440 下实测 219px） */
}
.nav-links a {
    flex: none; /* 单个链接同样不参与压缩，避免文字被压到互相叠压 */
    color: var(--ink); text-decoration: none; cursor: pointer;
    padding: var(--sp-2) var(--sp-3); border-radius: var(--radius-12);
    white-space: nowrap; /* 禁折行：过渡宽度下宁可收缩搜索框也不让导航文字竖排 */
    transition: background var(--dur-base) var(--ease-soft),
                color var(--dur-base) var(--ease-soft),
                transform var(--dur-base) var(--ease-soft);
}
.nav-links a:hover { color: var(--brand); background: rgba(255, 255, 255, .62); transform: translateY(-1px); }
.nav-links a.router-link-active { color: var(--brand-dark); background: var(--brand-light); }
.user-zone { order: 4; display: flex; align-items: center; gap: var(--sp-4); flex-shrink: 0; } /* 桌面端头像已在最右（铃铛 msg-slot order3 紧邻其左）；不参与压缩 */
.user-zone :deep(.el-badge) { display: inline-flex; align-items: center; vertical-align: middle; }
.bell { display: block; cursor: pointer; color: var(--ink-2); }
.user-chip { display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; font-size: var(--text-sm); color: var(--ink); }
.user-chip .nick { max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 登录按钮：琥珀实底微圆角（去胶囊去投影） */
.login-btn {
    background: var(--brand); color: var(--paper); text-decoration: none;
    padding: var(--sp-2) var(--sp-4); border-radius: var(--radius-sm); font-size: var(--text-sm); font-weight: 700;
}
.login-btn:hover { background: var(--brand-dark); }
/* flex 列容器：填充型页面以 flex:1 吃掉剩余高度 */
.app-main { flex: 1; display: flex; flex-direction: column; }
.app-main > * { width: 100%; }
/* 满屏页（地图页）：子页面自己撑满剩余高度并内部绝对定位，父层不能再有最小高度撑开 */
.app-main.fullbleed { min-height: 0; overflow: hidden; }
/* 页脚：一行淡色签名（去卡片化，G3-1 通栏留白） */
.footer {
    display: flex;
    justify-content: center;
    padding: var(--sp-5) var(--sp-3) var(--sp-6);
    font-size: var(--text-xs);
    color: var(--ink-2);
}
.footer b { color: var(--ink); font-weight: 700; }
/* ===== 移动端底部导航（默认隐藏，≤768 显示）：通栏卡面 + 素材线稿图标 ===== */
.tabbar { display: none; }
/* 管理后台（/admin）全宽度隐藏前台 tabbar：桌面端有独立侧栏布局；
   移动端抽屉自带「返回前台」入口，且后台壳底部留白不足，前台 tabbar 会遮住表格末行 */
.app-shell.wide .tabbar { display: none; }
.empty-tip {
    color: var(--ink-2); text-align: center; padding: var(--sp-7) var(--sp-3);
    background: var(--page); border: 1px dashed var(--line); border-radius: var(--radius);
}
/* 通知项：无框卡 + 极淡阴影（去微旋转贴纸感） */
.notify-item {
    background: var(--paper);
    border-radius: var(--radius);
    box-shadow: var(--shadow-soft);
    padding: var(--sp-3) var(--sp-4);
    margin-bottom: var(--sp-3);
}
.notify-title { display: flex; justify-content: space-between; font-weight: 700; font-size: var(--text-sm); color: var(--ink); }
.notify-time { color: var(--ink-2); font-weight: 400; font-size: var(--text-xs); }
.notify-content { color: var(--ink-2); font-size: var(--text-sm); margin-top: var(--sp-1); }
@media (max-width: 768px) {
    /* 满屏地图页：移动端不套顶栏，顶部搜索浮层由页面自己画（对齐美团地图） */
    .app-shell.fullbleed .topbar { display: none; }
    .topbar-inner { padding: var(--sp-4); gap: var(--sp-3); justify-content: flex-start; } /* 移动端与页面 16px 留白对齐：消息靠左、搜索居中、头像靠右 */
    /* 移动端顶栏三段式：消息（左）→ 搜索（居中）→ 头像（右）。
       左右固定同宽，搜索框 flex 吃掉中间，保证视觉居中。 */
    .msg-slot { order: 1; width: 28px; justify-content: flex-start; }
    /* 未登录时没有铃铛，收掉空占位，让搜索框真正居中 */
    .msg-slot.not-login { display: none; }
    .search-box { order: 2; flex: 1; max-width: none; min-width: 0; padding: var(--sp-2) var(--sp-3); } /* min-width:0 允许收缩；移动端恢复 flex:1 吃掉中间 */
    .ph-tip { display: none; } /* 窄屏占位文案收短 */
    .nav-links { display: none; } /* 顶部链接由底部导航接管 */
    .user-zone { order: 3; width: 28px; justify-content: flex-end; gap: 0; margin-left: 0; }
    .user-zone.not-login { width: auto; } /* 未登录显示「登录/注册」按钮，不锁宽 */
    .user-chip .nick { display: none; } /* 窄屏只留头像 */
    .footer { padding-bottom: var(--space-96); } /* 让位悬浮 tabbar */
    /* 通栏 tabbar：卡面 + 1px 上描边（对齐原型，去悬浮胶囊） */
    .tabbar {
        display: flex; position: fixed;
        left: 0; right: 0;
        bottom: 0;
        background: var(--paper);
        border-top: 1px solid var(--line);
        padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom));
        z-index: 200;
    }
    .tab {
        flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-1);
        font-size: var(--text-xs); color: var(--ink-2); text-decoration: none; cursor: pointer;
        font-weight: 600; padding: var(--sp-hair) 0;
    }
    /* 素材线稿图标：34px（验收项「Tab 图标放大」），未选中 60% 透明度 */
    .tab img { width: 34px; height: 34px; object-fit: contain; opacity: .6; }
    .tab.on { color: var(--brand); }
    .tab.on img { opacity: 1; }

    /* 4.5 轮：顶栏已无 Logo（搜索框保留）；移动端顶栏 = 搜索框 + 右侧铃铛 + 头像（地图满屏页整条顶栏隐藏） */
}
/* 桌面过渡档（≤950）：搜索框收缩后示例提示显示不全，纯装饰文案直接隐藏 */
@media (max-width: 950px) {
    .ph-tip { display: none; }
}

/* ============================================================
   桌面端（≥769）：真正的宽幅桌面布局（与移动端同源设计语言）
   - 顶部导航链接恢复显示（导航走顶栏：导览图/口碑榜/社区/AI/写点评）
   - 底部 tabbar 回落基础态 display:none（移动端专属导航，桌面不渲染形态）
   - 页脚保持常规留白（无悬浮条让位需求）
   - 管理后台（/admin）宽幅全屏：前台顶栏/页脚已由模板 v-if 隐藏，
     后台头部与侧栏由 admin-layout 自管
   ============================================================ */
@media (min-width: 769px) {
    .app-shell { min-height: 100vh; }
}
/* 窄桌面过渡档（769–900）：导航项收一档内边距与字号，保证 6 项 + 搜索框 + 头像同排不挤掉 */
@media (min-width: 769px) and (max-width: 900px) {
    .topbar-inner { gap: var(--sp-3); }
    .nav-links { gap: 0; font-size: var(--text-xs); }
    .nav-links a { padding: var(--sp-2) var(--sp-2); }
    .search-box { padding: var(--sp-2) var(--sp-3); }
}
</style>
