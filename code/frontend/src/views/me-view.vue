<template>
    <div class="page-wrap me-page">
        <!-- 顶部账号区（C16：删除左上角返回键，位置留空不补；头像与导航栏共用 UserAvatar，随资料编辑实时同步） -->
        <div class="me-head">
            <user-avatar class="head-av" :user="auth.user" :size="44" />
            <b class="nick">{{ nick_text }}</b>
            <!-- 校内已认证签（C17 头像防压扁由 avatar-fix 保证） -->
            <span v-if="auth.user?.fzu_verified" class="vbadge" :title="`学号 ${auth.user?.fzu_uid || ''}`">校内已认证</span>
            <el-tag v-if="auth.user?.role === 1" size="small">管理员</el-tag>
            <button class="edit-btn" @click="open_profile">编辑资料</button>
        </div>

        <!-- 初始口令提示条（r80）：仍用统一初始口令时置顶提醒尽快改密 -->
        <div v-if="auth.user?.fzu_must_change_password" class="pwd-tip fade-up">
            <span class="pt-txt">当前仍在使用统一初始口令，为保障账号安全请尽快修改「统一身份口令」。</span>
            <button class="pt-btn" @click="open_fzu_pwd">立即修改</button>
        </div>

        <!-- 社交数据：参考成熟「我的」页，数字前置；关注/粉丝可点，获赞只读 -->
        <div class="statrow">
            <router-link class="stat" :to="{ path: '/follows', query: { tab: 'fans' } }">
                <b>{{ follow_counts.follower_count }}</b>
                <span>粉丝</span>
            </router-link>
            <router-link class="stat" to="/follows">
                <b>{{ follow_counts.following_count }}</b>
                <span>关注</span>
            </router-link>
            <div class="stat">
                <b>{{ like_count }}</b>
                <span>获赞</span>
            </div>
        </div>

        <!-- 两张主卡：打卡足迹 / 创作与成就。手账作为一级入口，不再埋进足迹页 -->
        <div class="main-cards fade-up">
            <router-link class="main-card" to="/footprint">
                <span class="mc-kicker">打卡足迹</span>
                <b class="mc-num score-num">{{ ck_stats.totalDays }}<em>天</em></b>
                <span class="mc-sub">连续 {{ ck_stats.continuousDays }} 天 · 本月 {{ ck_stats.monthCanteens }} 家</span>
                <span class="mc-link">查看足迹 ›</span>
            </router-link>
            <section class="main-card" role="button" tabindex="0"
                @click="$router.push('/achievements')"
                @keydown.enter="$router.push('/achievements')">
                <span class="mc-kicker">创作与成就</span>
                <b class="mc-num score-num">{{ journal_count }}<em>篇手账</em></b>
                <span class="mc-sub">点评 {{ counts.reviews }} · 动态 {{ counts.posts }}</span>
                <div class="mc-ops">
                    <router-link class="mc-btn" to="/journal/edit" @click.stop>创作手账</router-link>
                    <span class="mc-link">成就 ›</span>
                </div>
            </section>
        </div>

        <!-- 工具区：两行方案
             第一行「常用工具」固定 4 个高频入口（收藏 / 我的点评 / 打卡足迹 / 每日签到），不滑动；
             第二行「更多工具」横向滑动分页，承载其余低频入口。
             分组只体现在排序里：常用在前，其余按内容 → 足迹 → AI → 共建设置排列。 -->
        <section class="tool-block fade-up">
            <div class="tb-head"><h3>常用工具</h3></div>
            <div class="tool-grid">
                <component
                    :is="it.action ? 'button' : 'router-link'"
                    v-for="it in QUICK_TOOLS" :key="it.key" class="tool-item"
                    :class="{ 'is-action': it.action }"
                    :to="it.to" :type="it.action ? 'button' : null"
                    :disabled="it.action === 'export' && exporting"
                    @click="it.action === 'export' ? export_data() : null"
                >
                    <span class="tool-ico" :class="`tint-${it.tint || 'amber'}`">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                            <path v-for="(d, i) in it.d" :key="i" :d="d" />
                        </svg>
                    </span>
                    <span class="tool-label">{{ it.label }}</span>
                </component>
            </div>
        </section>

        <!-- 第二行：更多工具，两页左右滑；第一行永远固定 -->
        <section class="tool-block fade-up">
            <div class="tb-head">
                <h3>更多工具</h3>
                <span class="tb-hint">左右滑动 · {{ tool_page + 1 }}/{{ TOOL_PAGES.length }}</span>
            </div>
            <div ref="tool_track" class="tool-track" @scroll.passive="on_tool_scroll">
                <div v-for="(page, pi) in TOOL_PAGES" :key="pi" class="tool-page">
                    <component
                        :is="it.action ? 'button' : 'router-link'"
                        v-for="it in page" :key="it.key" class="tool-item"
                        :class="{ 'is-action': it.action }"
                        :to="it.to" :type="it.action ? 'button' : null"
                        :disabled="it.action === 'export' && exporting"
                        @click="it.action === 'export' ? export_data() : null"
                    >
                        <span class="tool-ico" :class="`tint-${it.tint || 'amber'}`">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                                <path v-for="(d, i) in it.d" :key="i" :d="d" />
                            </svg>
                        </span>
                        <span class="tool-label">{{ it.label }}</span>
                    </component>
                </div>
            </div>
            <div class="tool-dots" role="tablist" aria-label="更多工具分页">
                <button
                    v-for="(page, i) in TOOL_PAGES" :key="i" type="button"
                    :class="{ on: tool_page === i }" :aria-label="`第 ${i + 1} 页`"
                    :aria-selected="tool_page === i" role="tab"
                    @click="go_tool_page(i)"
                ></button>
            </div>
        </section>

        <!-- 我的三板块：点评 / 打卡 / 动态（胶囊 Tab 直接切换） -->
        <section class="my-feed fade-up">
            <div class="tabs" role="tablist">
                <button
                    v-for="t in TABS" :key="t.key" class="tab" :class="{ on: active_tab === t.key }"
                    role="tab" :aria-selected="active_tab === t.key" @click="switch_tab(t.key)"
                >
                    {{ t.name }}<em>{{ counts[t.key] || 0 }}</em>
                </button>
            </div>

            <div v-if="!auth.is_login" class="mf-panel mf-center">
                登录后查看你的点评、打卡与动态
                <button class="mf-write" @click="$router.push('/login')">去登录</button>
            </div>
            <div v-else-if="feed_loading" class="mf-panel mf-center">正在加载…</div>

            <template v-else>
                <!-- 点评 -->
                <div v-if="active_tab === 'reviews'" class="mf-panel">
                    <button v-for="r in my_feed" :key="r.id" class="mf-item" @click="open_feed(r)">
                        <span class="mf-top">
                            <b class="mf-subject">{{ r.subjectName }}</b>
                            <span v-if="r.overallScore > 0" class="mf-score score-num">★ {{ Number(r.overallScore).toFixed(1) }}</span>
                            <span v-if="r.status === 1" class="mf-state">审核中</span>
                        </span>
                        <span class="mf-body">{{ r.content }}</span>
                        <span class="mf-foot">
                            {{ time_ago(r.createdAt) }}
                            <em v-if="r.images && r.images.length">{{ r.images.length }} 张图</em>
                        </span>
                    </button>
                    <div v-if="!my_feed.length" class="mf-center">
                        还没有点评，写下第一条真实体验吧
                        <button class="mf-write" @click="$router.push('/search')">去点评</button>
                    </div>
                </div>

                <!-- 打卡：左侧实拍封面 + 食堂/菜品/备注 -->
                <div v-else-if="active_tab === 'checkins'" class="mf-panel">
                    <button v-for="c in my_checkins" :key="c.id" class="mf-item ck-row" @click="$router.push(`/checkin/${c.id}`)">
                        <span class="mf-cover">
                            <img v-if="checkin_cover(c)" :src="checkin_cover(c)" alt="" loading="lazy" />
                            <img v-else class="ic" src="/assets/icons/ill-checkin.png" alt="" />
                            <i v-if="c.photos && c.photos.length > 1" class="mf-more">+{{ c.photos.length - 1 }}</i>
                        </span>
                        <span class="mf-main">
                            <span class="mf-top">
                                <b class="mf-subject">{{ c.canteenName }}</b>
                                <span class="mf-date">{{ c.checkinDate }}</span>
                            </span>
                            <span v-if="c.dishes && c.dishes.length" class="mf-tags">
                                <em v-for="d in c.dishes.slice(0, 3)" :key="d.id">{{ d.name }}</em>
                                <em v-if="c.dishes.length > 3" class="mf-more-tag">+{{ c.dishes.length - 3 }}</em>
                            </span>
                            <span v-if="c.note" class="mf-body clamp2">{{ c.note }}</span>
                        </span>
                    </button>
                    <div v-if="!my_checkins.length" class="mf-center">
                        还没有打卡，去食堂逛逛吧
                        <button class="mf-write" @click="$router.push('/search')">去逛逛</button>
                    </div>
                </div>

                <!-- 手账：直接展示自己的贴纸手账，不再要求先进足迹页 -->
                <div v-else-if="active_tab === 'journals'" class="mf-panel">
                    <button v-for="j in journals" :key="j.id" class="mf-item ck-row" @click="$router.push(`/journal/${j.id}`)">
                        <span class="mf-cover">
                            <img :src="journal_cover(j)" alt="" loading="lazy" />
                        </span>
                        <span class="mf-main">
                            <span class="mf-top">
                                <b class="mf-subject">{{ j.title || j.date }}</b>
                                <span class="mf-date">{{ j.date }}</span>
                            </span>
                            <span class="mf-body clamp2">{{ j.text || '用贴纸记录了这一餐的美好' }}</span>
                            <span class="mf-foot">{{ (j.layout || []).length }} 个贴纸/文字贴</span>
                        </span>
                    </button>
                    <div v-if="!journals.length" class="mf-center">
                        还没有手账，去创作第一篇贴纸手账
                        <button class="mf-write" @click="$router.push('/journal/edit')">创作手账</button>
                    </div>
                </div>

                <!-- 动态：正文 + 实拍缩略图 -->
                <div v-else class="mf-panel">
                    <button v-for="p in my_posts" :key="p.id" class="mf-item" @click="$router.push(`/post/p-${p.id}`)">
                        <span class="mf-top">
                            <span class="mf-post-text">{{ p.content }}</span>
                            <span v-if="p.visibility === 2" class="mf-state">仅关注</span>
                            <span v-else-if="p.visibility === 3" class="mf-state">仅自己</span>
                        </span>
                        <span v-if="post_imgs(p).length" class="mf-imgs">
                            <img v-for="(src, i) in post_imgs(p)" :key="i" :src="src" alt="" loading="lazy" />
                        </span>
                        <span class="mf-foot">
                            {{ time_ago(p.created_at) }}
                            <em v-if="p.like_count">{{ p.like_count }} 赞</em>
                            <em v-if="p.refs && p.refs.length">{{ p.refs.length }} 个地点</em>
                        </span>
                    </button>
                    <div v-if="!my_posts.length" class="mf-center">
                        还没有发布动态
                        <button class="mf-write" @click="$router.push('/post-publish')">发动态</button>
                    </div>
                </div>
            </template>
        </section>

        <!-- 编辑资料弹窗：左「当前头像预览」+ 右「昵称」，下方一排预设头像，最后是自定义上传
             布局逻辑：先看结果（大预览随选择实时变化），再选（预设一排），再改（昵称），
             邮箱不进这里——账号相关都收在「设置 → 账号与安全」，资料弹窗只留展示身份。 -->
        <el-dialog v-model="pf_open" title="编辑资料" width="440px" class="pf-dialog">
            <el-form ref="pf_ref" :model="pf_form" :rules="pf_rules" label-position="top" @submit.prevent="save_profile">
                <!-- 顶部：大头像预览 + 昵称输入，视线从左到右 -->
                <div class="pf-head">
                    <div class="pf-preview">
                        <user-avatar
                            :user="pf_form.avatarObjectKey
                                ? { ...auth.user, avatar_object_key: pf_form.avatarObjectKey }
                                : { id: auth.user?.id || 0, avatar: pf_form.avatar }"
                            :size="64"
                        />
                    </div>
                    <el-form-item label="昵称" prop="nickname" class="pf-nick">
                        <el-input v-model="pf_form.nickname" maxlength="32" placeholder="起一个展示给大家的名字" show-word-limit />
                    </el-form-item>
                </div>

                <!-- 预设头像：一行八款，选中态用品牌色描边 + 外圈留白 -->
                <div class="pf-section">
                    <div class="pf-label">
                        <span>预设头像</span>
                        <span class="pf-hint">选一款直接用</span>
                    </div>
                    <div class="pf-avatars">
                        <button
                            v-for="i in 8" :key="i" type="button"
                            class="pf-av" :class="{ on: !pf_form.avatarObjectKey && pf_form.avatar === i }"
                            :aria-label="`预设头像 ${i}`" :aria-pressed="!pf_form.avatarObjectKey && pf_form.avatar === i"
                            @click="pick_avatar(i)"
                        >
                            <user-avatar :user="{ id: i - 1, avatar: i }" :size="30" borderless />
                        </button>
                    </div>
                </div>

                <!-- 自定义头像：虚线卡片，有图时显示缩略图 -->
                <div class="pf-section">
                    <div class="pf-label">
                        <span>自定义头像</span>
                        <span class="pf-hint">正方形裁切，8MB 内</span>
                    </div>
                    <cover-uploader v-model="pf_form.avatarObjectKey" :ratio="1" :presets="false" tip="上传自己的头像" />
                </div>
            </el-form>
            <template #footer>
                <el-button @click="pf_open = false">取消</el-button>
                <el-button type="primary" :loading="pf_saving" @click="save_profile">保存</el-button>
            </template>
        </el-dialog>

        <!-- 修改密码弹窗：旧密码 + 新密码（强度条）+ 新密码确认 -->
        <el-dialog v-model="pwd_open" title="修改密码" width="400px">
            <el-form ref="pwd_ref" :model="pwd_form" :rules="pwd_rules" label-width="76px" @submit.prevent="save_password">
                <el-form-item label="旧密码" prop="oldPassword">
                    <el-input v-model="pwd_form.oldPassword" type="password" show-password placeholder="当前密码" />
                </el-form-item>
                <el-form-item label="新密码" prop="newPassword">
                    <el-input v-model="pwd_form.newPassword" type="password" show-password placeholder="至少 6 位，建议字母 + 数字" />
                    <div v-if="pwd_level > 0" class="pwd-meter" :class="`st-${pwd_level}`">
                        <i class="seg on" /><i class="seg" :class="{ on: pwd_level >= 2 }" /><i class="seg" :class="{ on: pwd_level >= 3 }" />
                        <em class="pwd-label">{{ PWD_STRENGTH_TEXT[pwd_level] }}</em>
                    </div>
                </el-form-item>
                <el-form-item label="新密码" prop="confirm">
                    <el-input v-model="pwd_form.confirm" type="password" show-password placeholder="再输一遍新密码" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="pwd_open = false">取消</el-button>
                <el-button type="primary" :loading="pwd_saving" @click="save_password">确认修改</el-button>
            </template>
        </el-dialog>

        <!-- 福大认证弹窗：已绑定态「认证信息」查看 + 解绑；绑定一律跳授权页 -->
        <el-dialog v-model="fzu_open" title="福大统一身份认证" width="420px">
            <div class="fzu-info card">
                <span class="fzu-badge-big">福大认证</span>
                <div class="fzu-rows">
                    <div><i>认证姓名</i><b>{{ auth.user?.fzu_name }}</b></div>
                    <div><i>学号</i><b>{{ auth.user?.fzu_uid }}</b></div>
                    <div><i>登录方式</i><b>学号 + 统一身份认证（SSO）</b></div>
                </div>
            </div>
            <template #footer>
                <el-button @click="fzu_open = false">关闭</el-button>
                <el-button type="danger" :loading="fzu_saving" @click="do_fzu_unbind">解绑认证</el-button>
            </template>
        </el-dialog>

        <!-- 统一身份口令（r80）：当前口令 + 新口令 + 确认新口令（双重输入，两次新口令必须一致） -->
        <el-dialog v-model="fpwd_open" title="修改统一身份口令" width="420px">
            <div class="fpwd-hint">
                <template v-if="auth.user?.fzu_must_change_password">
                    首次登录使用的是统一初始口令，请在此设置只属于自己的口令。
                </template>
                <template v-else>
                    修改后学号登录（统一身份认证）需使用新口令，本地账号密码不受影响。
                </template>
            </div>
            <el-form ref="fpwd_ref" :model="fpwd_form" :rules="fpwd_rules" label-width="92px" @submit.prevent="save_fzu_pwd">
                <el-form-item label="当前口令" prop="oldPassword">
                    <el-input v-model="fpwd_form.oldPassword" type="password" show-password placeholder="当前统一身份口令" />
                </el-form-item>
                <el-form-item label="新口令" prop="newPassword">
                    <el-input v-model="fpwd_form.newPassword" type="password" show-password placeholder="至少 6 位，建议字母 + 数字" />
                </el-form-item>
                <el-form-item label="确认新口令" prop="confirmPassword">
                    <el-input v-model="fpwd_form.confirmPassword" type="password" show-password placeholder="再输一遍新口令" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="fpwd_open = false">取消</el-button>
                <el-button type="primary" :loading="fpwd_saving" @click="save_fzu_pwd">确认修改</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 个人中心「我的」（/me）：对齐 P19 原型 + 修改说明 C16~C21
 * - C16 删除左上角返回键（位置留空不补）
 * - C17 头像 44px 正圆 + avatar-fix 防压扁
 * - C18 统计行去胶囊：纯文字，无外框
 * - C19 关注/粉丝 → /follows（粉丝带 ?tab=fans）；列表与关系状态由后端 follow_relation 提供
 * - C21 三功能入口纵向：图标 30px 在上、文字在下
 * - 我的点评/收藏清单已拆分至 my-reviews-view / collection-view 独立页
 */
import { ref, computed, onMounted, onActivated, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import UserAvatar from '../components/user-avatar.vue';
import CoverUploader from '../components/cover-uploader.vue';
import { api_auth, api_checkin, api_journal, api_privacy, api_user } from '../api';
import { useAuthStore } from '../stores/auth';
import { pwd_strength, PWD_STRENGTH_TEXT, time_ago, img_url } from '../utils/format';
import { save_blob } from '../utils/save-file';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

/** 昵称（登录态数据，缺省兜底） */
const nick_text = computed(() => auth.user?.nickname || '福大食客');

/** 导出进行中标记：避免连点重复请求 */
const exporting = ref(false);

/**
 * 导出个人数据（T-16）：拉取 JSON 后由浏览器直接下载，不在服务端落文件
 */
async function export_data() {
    if (exporting.value) return;
    exporting.value = true;
    try {
        const d = await api_privacy.export_mine('all');
        const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
        const mode = await save_blob(blob, `dafu-data-${new Date().toISOString().slice(0, 10)}.json`, { title: '导出个人数据' });
        if (mode === 'shared') ElMessage.success('已打开系统分享，可保存或发送导出文件');
        else if (mode === 'downloaded') ElMessage.success('个人数据已导出');
    } finally {
        exporting.value = false;
    }
}

/* ================= 我的四板块：点评 / 打卡 / 动态 / 手账 ================= */
const TABS = [
    { key: 'reviews', name: '点评' },
    { key: 'checkins', name: '打卡' },
    { key: 'posts', name: '动态' },
    { key: 'journals', name: '手账' },
];
const active_tab = ref('reviews');
const feed_loading = ref(false);
const counts = ref({ reviews: 0, checkins: 0, posts: 0, journals: 0 });
const my_feed = ref([]);
const my_checkins = ref([]);
const my_posts = ref([]);
const journals = ref([]);
const follow_counts = ref({ following_count: 0, follower_count: 0 });
const like_count = ref(0);
const ck_stats = ref({ totalDays: 0, continuousDays: 0, monthCanteens: 0 });
const journal_count = computed(() => journals.value.length);
/** 已加载过的板块（切换时只在首次拉取，避免重复请求） */
const loaded = ref({ reviews: false, checkins: false, posts: false, journals: false });

/**
 * 拉取我的手账列表（与足迹页共用 /journal）
 */
async function load_journals() {
    try {
        const list = await api_journal.list();
        journals.value = Array.isArray(list) ? list : [];
        counts.value.journals = journals.value.length;
        loaded.value.journals = true;
    } catch {
        journals.value = [];
    }
}

/**
 * 拉取打卡统计与手账数量：主卡与手账 Tab 共用
 */
async function load_overview() {
    if (!auth.is_login) return;
    const [ck, js] = await Promise.allSettled([api_checkin.stats(), api_journal.list()]);
    if (ck.status === 'fulfilled') {
        const c = ck.value || {};
        ck_stats.value = {
            totalDays: Number(c.totalDays) || 0,
            continuousDays: Number(c.continuousDays) || 0,
            monthCanteens: Number(c.monthCanteens) || 0,
        };
    }
    if (js.status === 'fulfilled') {
        journals.value = Array.isArray(js.value) ? js.value : [];
        counts.value.journals = journals.value.length;
        loaded.value.journals = true;
    }
}

/**
 * 加载本人某个板块：点评 / 打卡 / 动态 / 手账（第一页，含总数）
 * @param {'reviews'|'checkins'|'posts'|'journals'} tab
 */
async function load_tab(tab = active_tab.value) {
    if (!auth.is_login || !auth.user?.id) return;
    feed_loading.value = true;
    // 手账走独立接口；个人主页 profile 只接受 reviews/checkins/posts 三板块
    if (tab === 'journals') {
        try { await load_journals(); } finally { feed_loading.value = false; }
        return;
    }
    try {
        const d = await api_user.profile(auth.user.id, { tab, page: 1 });
        counts.value = { ...counts.value, ...(d.counts || {}) };
        if (d.follow) follow_counts.value = { ...follow_counts.value, ...d.follow };
        if (d.stats) like_count.value = Number(d.stats.like_count) || 0;
        if (tab === 'reviews') my_feed.value = d.reviews?.list || [];
        else if (tab === 'checkins') my_checkins.value = d.checkins?.list || [];
        else if (tab === 'posts') my_posts.value = d.posts?.list || [];
        loaded.value[tab] = true;
    } catch {
        if (tab === 'reviews') my_feed.value = [];
        else if (tab === 'checkins') my_checkins.value = [];
        else if (tab === 'posts') my_posts.value = [];
    } finally {
        feed_loading.value = false;
    }
}

/**
 * 切换板块（已加载过的直接显示）
 * @param {'reviews'|'checkins'|'posts'|'journals'} key
 */
function switch_tab(key) {
    if (active_tab.value === key) return;
    active_tab.value = key;
    if (!loaded.value[key]) load_tab(key);
}

/**
 * 图片键归一：preset: 预设封面走静态素材，其余走 /img 代理
 * @param {string} key
 * @returns {string}
 */
function cover_url(key) {
    if (!key) return '';
    return key.startsWith('preset:') ? `/preset-cover/${key.slice(7)}.svg` : img_url(key);
}

/**
 * 打卡封面：优先打卡实拍图，其次食堂封面，最后第一道菜的封面
 * @param {Object} c
 * @returns {string}
 */
function checkin_cover(c) {
    const first = (c.photos || [])[0];
    if (first) return img_url(first);
    const canteen = cover_url(c.canteenCover);
    if (canteen) return canteen;
    const dish = (c.dishes || []).find((d) => d.cover);
    return dish ? cover_url(dish.cover) : '';
}

/**
 * 动态实拍缩略图：只取图片媒体，最多 3 张
 * @param {Object} p
 * @returns {string[]}
 */
function post_imgs(p) {
    return (p.media || [])
        .filter((m) => m.kind === 'image' && m.key)
        .slice(0, 3)
        .map((m) => img_url(m.key));
}

/**
 * 跳转点评对象详情（菜品 / 档口 / 食堂）
 * @param {Object} r
 */
function open_feed(r) {
    if (r.subjectType === 0) router.push(`/dish/${r.subjectId}`);
    else if (r.subjectType === 1) router.push(`/station/${r.subjectId}`);
    else if (r.subjectType === 2) router.push(`/canteen/${r.subjectId}`);
}

/* ================= 工具区：两行方案 =================
 * 第一行「常用工具」固定 4 个高频入口，不滑动；
 * 第二行「更多工具」两页左右滑，低频入口按「内容 → 足迹 → AI → 共建设置」排序。
 * 宠物不从「我的」进，统一走 AI 助手「福宝」的身份区。
 */
const QUICK_TOOLS = [
    { key: 'collection', label: '收藏', tint: 'rose', to: '/collection', d: ['M7 3.5h10a1 1 0 011 1V21l-6-3.5L6 21V4.5a1 1 0 011-1z'] },
    { key: 'my-reviews', label: '我的点评', tint: 'amber', to: '/my-reviews', d: ['M21 12a8 8 0 0 1-8 8H4l2.2-3.3A8 8 0 1 1 21 12z', 'M8.5 11h7M8.5 14h4.5'] },
    { key: 'footprint', label: '打卡足迹', tint: 'mint', to: '/footprint', d: ['M12 21s-7-5.2-7-11a7 7 0 0114 0c0 5.8-7 11-7 11z', 'M12 12.6a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2z'] },
    { key: 'signin', label: '每日签到', tint: 'amber', to: '/checkin', d: ['M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17z', 'M8.5 12.3l2.4 2.4 4.6-4.8'] },
];

const TOOL_PAGES = [
    [
        { key: 'notify', label: '通知', tint: 'blue', to: '/notifications', d: ['M18 9a6 6 0 10-12 0c0 5-2 6-2 6h16s-2-1-2-6', 'M10 19a2 2 0 004 0'] },
        { key: 'tasks', label: '任务中心', tint: 'blue', to: '/tasks', d: ['M7 4h10a3 3 0 013 3v10a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3z', 'M9 12.5l2.2 2.2L15.5 10'] },
        { key: 'achievements', label: '成就头衔', tint: 'amber', to: '/achievements', d: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.9z'] },
        { key: 'follows', label: '关注粉丝', tint: 'mint', to: '/follows', d: ['M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2', 'M9 11a4 4 0 100-8 4 4 0 000 8', 'M22 21v-2a4 4 0 00-3-3.87', 'M16 3.13a4 4 0 010 7.75'] },
        { key: 'drafts', label: '草稿箱', tint: 'blue', to: '/drafts', d: ['M6 4h9l4 4v12H6z', 'M14 4v5h5', 'M9 13h7M9 17h5'] },
        { key: 'diet', label: '饮食档案', tint: 'mint', to: '/ai/profile', d: ['M4 5h16v14H4z', 'M8 9h8M8 13h8M8 16h5'] },
        { key: 'wheel', label: '美食转盘', tint: 'amber', to: '/ai/wheel', d: ['M12 4v8l5.7 5.7', 'M12 3a9 9 0 100 18 9 9 0 000-18z'] },
        { key: 'mbti', label: '饭BTI', tint: 'rose', to: '/ai/mbti', d: ['M12 3a9 9 0 100 18 9 9 0 000-18z', 'M8.6 9.8h.01M15.4 9.8h.01', 'M8 14.4c1.2 1.5 2.5 2.2 4 2.2s2.8-.7 4-2.2'] },
    ],
    [
        { key: 'contribute', label: '共建提交', tint: 'coral', to: '/contribute', d: ['M12 4v16M4 12h16'] },
        { key: 'report', label: '举报记录', tint: 'coral', to: '/report', d: ['M12 4.5L2.8 19.5h18.4z', 'M12 10.5v4M12 17.2h.01'] },
        { key: 'export', label: '导出数据', tint: 'mint', action: 'export', d: ['M12 3v12', 'M7.5 10.5L12 15l4.5-4.5', 'M4 19h16'] },
        { key: 'settings', label: '设置', tint: 'ink', to: '/settings', d: ['M4 7h16M4 12h16M4 17h16', 'M9 7a2 2 0 11-4 0 2 2 0 014 0z', 'M17 12a2 2 0 11-4 0 2 2 0 014 0z', 'M11 17a2 2 0 11-4 0 2 2 0 014 0z'] },
    ],
];

/* 第二行分页：滚动停止后按页宽归位，圆点与滑动共用同一个 page 状态 */
const tool_page = ref(0);
const tool_track = ref(null);

/**
 * 滚动时同步当前页（用于圆点高亮）
 */
function on_tool_scroll() {
    const el = tool_track.value;
    if (!el) return;
    const width = el.clientWidth || 1;
    const page = Math.round(el.scrollLeft / width);
    tool_page.value = Math.min(Math.max(page, 0), TOOL_PAGES.length - 1);
}

/**
 * 点圆点翻到指定页
 * @param {number} i 页索引
 */
function go_tool_page(i) {
    tool_page.value = i;
    const el = tool_track.value;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
}

/**
 * 手账封面：cover 对象键 → /img/；内置贴纸静态路径直接用；无封面用主题贴纸兜底
 * @param {object} j 手账
 */
function journal_cover(j) {
    if (j.cover) return j.cover.startsWith('/assets/') ? j.cover : cover_url(j.cover);
    const first = (j.layout || []).find((b) => b.kind === 'sticker');
    return first ? first.src : '/assets/food-stickers/food-02.png';
}

/* ================= 编辑资料 ================= */
const pf_open = ref(false);
const pf_ref = ref(null);
const pf_saving = ref(false);
const pf_form = ref({ nickname: '', email: '', avatar: 0, avatarObjectKey: null });
const pf_rules = {
    nickname: [
        { required: true, message: '昵称不能为空', trigger: 'blur' },
        { max: 32, message: '昵称最长 32 个字符', trigger: 'blur' },
    ],
};

/**
 * 打开编辑资料弹窗（回填当前用户信息）
 */
function open_profile() {
    pf_form.value = {
        nickname: auth.user?.nickname || '',
        email: auth.user?.email || '',
        avatar: auth.user?.avatar || 0,
        avatarObjectKey: auth.user?.avatar_object_key || auth.user?.avatarObjectKey || null,
    };
    pf_open.value = true;
}

/**
 * 选择预设头像（编号 1-8 显式生效；清除自定义头像引用）
 * @param {number} i - 预设编号 1-8（0 为「自动」未选状态）
 */
function pick_avatar(i) {
    pf_form.value.avatar = i;
    pf_form.value.avatarObjectKey = null;
}

/**
 * 保存资料：提交后合并进 auth store（顶栏/头部即时刷新）
 * 邮箱不在这里改（已移到「设置 → 账号与安全」），所以不带 email 字段，避免覆盖成空串。
 */
async function save_profile() {
    const valid = await pf_ref.value.validate().catch(() => false);
    if (!valid) return;
    pf_saving.value = true;
    try {
        const d = await api_auth.update_profile({
            nickname: pf_form.value.nickname,
            avatar: pf_form.value.avatar,
            avatarObjectKey: pf_form.value.avatarObjectKey,
        });
        auth.apply_user(d);
        ElMessage.success('资料已更新');
        pf_open.value = false;
    } catch { /* 拦截器已提示 */ } finally {
        pf_saving.value = false;
    }
}

/* ================= 修改密码 ================= */
const pwd_open = ref(false);
const pwd_ref = ref(null);
const pwd_saving = ref(false);
const pwd_form = ref({ oldPassword: '', newPassword: '', confirm: '' });
const pwd_level = computed(() => pwd_strength(pwd_form.value.newPassword));
const pwd_rules = {
    oldPassword: [{ required: true, message: '请输入当前密码', trigger: 'blur' }],
    newPassword: [
        { required: true, message: '请设置新密码', trigger: 'blur' },
        { min: 6, message: '新密码至少 6 位', trigger: 'blur' },
        {
            validator: (_r, v, cb) => (v && v === pwd_form.value.oldPassword ? cb(new Error('新密码不能与旧密码相同')) : cb()),
            trigger: 'blur',
        },
    ],
    confirm: [
        { required: true, message: '请再次输入新密码', trigger: 'blur' },
        {
            validator: (_r, v, cb) => (v === pwd_form.value.newPassword ? cb() : cb(new Error('两次输入的密码不一致'))),
            trigger: 'blur',
        },
    ],
};

/**
 * 打开修改密码弹窗（清空表单）
 */
function open_pwd() {
    pwd_form.value = { oldPassword: '', newPassword: '', confirm: '' };
    pwd_open.value = true;
}

/**
 * 响应 ?dialog=pwd|fzu|fzu-pwd：从设置页「账号与安全」跳转后自动打开对应弹窗
 */
function open_by_query() {
    const d = route.query.dialog;
    if (d === 'pwd') open_pwd();
    else if (d === 'fzu') open_fzu();
    else if (d === 'fzu-pwd') open_fzu_pwd();
}

/**
 * 挂载：拉一次 /auth/me 刷新认证态（初始口令标记 fzu_must_change_password 只在此接口下发）
 */
async function refresh_me() {
    if (!auth.token) return;
    try {
        const u = await api_auth.me();
        auth.apply_user(u);
    } catch { /* 静默降级：不影响页面其他内容 */ }
}

onMounted(async () => {
    open_by_query();
    await refresh_me();
    await Promise.all([load_tab(), load_overview()]);
});

// keep-alive 返回本页：刷新主卡统计与当前 Tab（发完手账/打卡后数字不滞后）
let activated_once = false;
onActivated(() => {
    if (!activated_once) { activated_once = true; return; }
    load_overview();
    load_tab(active_tab.value);
});

watch(() => route.query.dialog, open_by_query);

/**
 * 保存新密码（后端验旧密码；成功后保持当前登录态）
 */
async function save_password() {
    const valid = await pwd_ref.value.validate().catch(() => false);
    if (!valid) return;
    pwd_saving.value = true;
    try {
        await api_auth.update_password({
            oldPassword: pwd_form.value.oldPassword,
            newPassword: pwd_form.value.newPassword,
        });
        ElMessage.success('密码已修改，下次登录请使用新密码');
        pwd_open.value = false;
    } catch { /* 拦截器已提示（旧密码不正确等） */ } finally {
        pwd_saving.value = false;
    }
}

/* ================= 福大统一身份认证（r50/r51c） ================= */
const fzu_open = ref(false);
const fzu_saving = ref(false);

/**
 * 打开福大认证：绑定一律走「跳转授权页」流程，与真实 CAS 体验一致——
 * real 模式 302 跳校方登录页（回调页按 intent=bind 完成绑定）；
 * demo 模式跳本站授权页 /auth/fzu/authorize?intent=bind（校方风格表单）。
 * 已绑定（认证信息查看）始终开弹窗，无需再走认证。
 */
async function open_fzu() {
    if (auth.user?.fzu_verified) {
        fzu_open.value = true;
        return;
    }
    const { mode, loginUrl } = await api_auth.fzu_cas_mode();
    if (mode === 'real') {
        sessionStorage.setItem('fk_fzu_intent', 'bind');
        window.location.href = loginUrl;
        return;
    }
    router.push({ path: '/auth/fzu/authorize', query: { intent: 'bind' } });
}

/**
 * 解绑认证：二次确认后清除认证身份，「校内已认证」头衔随之消失
 */
async function do_fzu_unbind() {
    try {
        await ElMessageBox.confirm(
            '解绑后将失去「校内已认证」头衔，且不能再使用统一身份认证登录。确定解绑吗？',
            '解绑福大认证',
            { type: 'warning', confirmButtonText: '确定解绑', cancelButtonText: '再想想' }
        );
    } catch { return; }
    fzu_saving.value = true;
    try {
        const d = await api_auth.fzu_unbind();
        auth.apply_user(d);
        ElMessage.success('已解绑福大认证');
        fzu_open.value = false;
    } catch { /* 拦截器已提示 */ } finally {
        fzu_saving.value = false;
    }
}

/* ================= 统一身份口令（r80） ================= */
const fpwd_open = ref(false);
const fpwd_ref = ref(null);
const fpwd_saving = ref(false);
const fpwd_form = ref({ oldPassword: '', newPassword: '', confirmPassword: '' });
const fpwd_rules = {
    oldPassword: [{ required: true, message: '请输入当前统一身份口令', trigger: 'blur' }],
    newPassword: [
        { required: true, message: '请设置新口令', trigger: 'blur' },
        { min: 6, message: '新口令至少 6 位', trigger: 'blur' },
        {
            validator: (_r, v, cb) => (v && v === fpwd_form.value.oldPassword ? cb(new Error('新口令不能与当前口令相同')) : cb()),
            trigger: 'blur',
        },
    ],
    confirmPassword: [
        { required: true, message: '请再次输入新口令', trigger: 'blur' },
        {
            validator: (_r, v, cb) => (v === fpwd_form.value.newPassword ? cb() : cb(new Error('两次输入的新口令不一致'))),
            trigger: 'blur',
        },
    ],
};

/**
 * 打开「统一身份口令」弹窗：未绑定统一身份认证的账号先提示去绑定
 * （口令随学号托管在 fzu_account，没有学号就没有可改的对象）
 */
function open_fzu_pwd() {
    if (!auth.user?.fzu_verified) {
        ElMessage.warning('请先完成福大统一身份认证绑定，再修改统一身份口令');
        return;
    }
    fpwd_form.value = { oldPassword: '', newPassword: '', confirmPassword: '' };
    fpwd_open.value = true;
}

/**
 * 保存统一身份口令：三重输入（当前 + 新 + 确认），后端二次校验并清除初始口令标记
 */
async function save_fzu_pwd() {
    const valid = await fpwd_ref.value.validate().catch(() => false);
    if (!valid) return;
    fpwd_saving.value = true;
    try {
        const d = await api_auth.fzu_update_password({
            oldPassword: fpwd_form.value.oldPassword,
            newPassword: fpwd_form.value.newPassword,
            confirmPassword: fpwd_form.value.confirmPassword,
        });
        // 口令已改：本地标记同步清除，顶部初始口令提示条随之消失
        auth.apply_user({ fzu_must_change_password: !!d.must_change });
        ElMessage.success('统一身份口令已更新，下次学号登录请使用新口令');
        fpwd_open.value = false;
    } catch { /* 拦截器已提示（当前口令错误 / 两次不一致等） */ } finally {
        fpwd_saving.value = false;
    }
}
</script>

<style scoped>
/* 「我的」页不显示全局 footer（参考成熟「我的」页，底部只留 tabbar）；
   页面自身补足 tabbar 的遮挡高度，桌面恢复常规留白 */
.me-page { padding-bottom: var(--space-96); }
@media (min-width: 769px) {
    .me-page { padding-bottom: var(--sp-8); }
}

/* ===== 顶部账号区（C16 无返回键；C17 头像 44px 正圆防压扁） ===== */
.me-head {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) 0 0;
}
.head-av { width: 44px; height: 44px; border-radius: var(--radius-circle); }
.nick { font-size: var(--text-base); font-weight: 700; }
/* 校内已认证签：琥珀实底白字微圆角（禁胶囊） */
.vbadge {
    font-size: var(--text-xs);
    color: var(--paper);
    background: var(--brand);
    padding: var(--sp-1) var(--sp-2);
    border-radius: var(--radius-6);
    font-weight: 700;
    flex-shrink: 0;
}
.edit-btn {
    margin-left: auto;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--ink-3);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: var(--sp-2) var(--sp-3);
    cursor: pointer;
    flex-shrink: 0;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.edit-btn:hover { background: var(--brand-light); color: var(--brand-dark); }

/* ===== 初始口令提示条（r80）：淡纸底 + 虚线描边，与全站提示语言一致 ===== */
.pwd-tip {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    margin-top: var(--sp-3);
    padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
    color: var(--ink-2);
    background: var(--page);
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
}
.pt-txt { flex: 1; }
.pt-btn {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--brand-dark);
    background: var(--brand-light);
    border: none;
    border-radius: var(--radius-sm);
    padding: var(--sp-2) var(--sp-3);
    cursor: pointer;
}
.pt-btn:hover { color: var(--paper); background: var(--brand); }
/* 统一身份口令弹窗说明条 */
.fpwd-hint {
    margin-bottom: var(--sp-4);
    padding: var(--sp-3) var(--sp-3);
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
    color: var(--ink-2);
    background: var(--page);
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
}

/* ===== 社交数据（参考成熟「我的」页：数字前置，关注/粉丝可点） ===== */
.statrow {
    display: flex;
    justify-content: space-around;
    padding: var(--sp-4) var(--sp-2) 0;
}
.stat {
    display: flex; flex-direction: column; align-items: center; gap: var(--sp-hair);
    text-align: center; cursor: pointer; text-decoration: none; color: var(--ink);
}
.stat b { font-size: var(--text-base); font-weight: 800; line-height: var(--leading-sm); color: var(--ink); }
.stat span {
    display: block;
    font-size: var(--text-xs);
    color: var(--ink-2);
    font-weight: 400;
    margin-top: var(--sp-hair);
}

/* ===== 两张主卡：打卡足迹 / 创作与成就 ===== */
.main-cards { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3); margin-top: var(--sp-4); }
.main-card {
    display: flex; flex-direction: column; gap: var(--sp-1);
    min-height: 132px; padding: var(--sp-4);
    background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius-16);
    box-shadow: var(--shadow-soft); color: var(--ink); text-decoration: none;
    cursor: pointer;
    transition: transform var(--dur-base) var(--ease-soft), box-shadow var(--dur-base) var(--ease-soft);
}
.main-card:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(140, 110, 60, .12); }
.mc-kicker { font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); }
.mc-num { font-size: var(--text-2xl); font-weight: 800; line-height: var(--leading-lg); color: var(--ink); }
.mc-num em { font-style: normal; font-size: var(--text-xs); font-weight: 600; color: var(--ink-2); margin-left: var(--sp-1); }
.mc-sub { font-size: var(--text-xs); line-height: var(--leading-xs); color: var(--ink-2); }
.mc-link { margin-top: auto; font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); text-decoration: none; }
.mc-link:hover { color: var(--brand); text-decoration: underline; }
.mc-ops { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
.mc-btn {
    display: inline-flex; align-items: center; justify-content: center;
    padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-pill);
    background: var(--brand); color: var(--paper); text-decoration: none;
    font-size: var(--text-xs); font-weight: 700;
}
.mc-btn:hover { background: var(--brand-dark); }

/* ===== 工具区：第一行固定 4 个；第二行两页横滑 ===== */
.tool-block {
    margin-top: var(--sp-4); padding: var(--sp-3) var(--sp-3) var(--sp-2);
    background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius-16);
    box-shadow: var(--shadow-soft);
}
.tb-head { display: flex; align-items: baseline; justify-content: space-between; padding: 0 var(--sp-1) var(--sp-2); }
.tb-head h3 { margin: 0; font-size: var(--text-sm); font-weight: 700; color: var(--ink); }
.tb-hint { font-size: var(--text-xs); color: var(--ink-3); }
.tool-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--sp-2) 0; }
.tool-track {
    display: flex; overflow-x: auto; overflow-y: hidden;
    scroll-snap-type: x mandatory; scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
}
.tool-track::-webkit-scrollbar { display: none; }
.tool-page {
    flex: 0 0 100%; scroll-snap-align: start;
    display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--sp-2) 0;
}
.tool-item {
    display: flex; flex-direction: column; align-items: center; gap: var(--sp-2);
    padding: var(--sp-1) 0; border: 0; background: none; font-family: inherit;
    text-decoration: none; color: var(--ink); cursor: pointer;
    transition: transform var(--dur-base) var(--ease-soft);
}
.tool-item:hover { transform: translateY(-2px); }
.tool-item.is-action:disabled { opacity: .55; cursor: not-allowed; }
.tool-ico {
    width: 44px; height: 44px; border-radius: var(--radius-circle);
    display: flex; align-items: center; justify-content: center;
    color: var(--brand-dark); background: var(--brand-light);
    border: 1px solid rgba(255, 255, 255, .7);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .85), 0 4px 12px rgba(140, 110, 60, .08);
}
.tool-ico.tint-coral { background: #FBEBE2; color: #B9603F; }
.tool-ico.tint-rose  { background: #F8E9E9; color: #B45564; }
.tool-ico.tint-mint  { background: #E6F2E8; color: #3E7D58; }
.tool-ico.tint-blue  { background: #E6EEF8; color: #3E6596; }
.tool-ico.tint-ink   { background: #EDE7DA; color: var(--ink-2); }
.tool-label { font-size: var(--text-xs); font-weight: 600; text-align: center; white-space: nowrap; color: var(--ink); }
.tool-dots { display: flex; justify-content: center; align-items: center; gap: var(--sp-2); padding-top: var(--sp-2); }
.tool-dots button {
    width: 6px; height: 6px; padding: 0; border: 0; border-radius: var(--radius-circle);
    background: var(--line); cursor: pointer;
    transition: width var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.tool-dots button.on { width: 16px; border-radius: var(--radius-pill); background: var(--brand); }

/* 我的三板块：胶囊 Tab + 单卡内容 */
.my-feed { margin-top: var(--sp-5); }
.tabs { display: flex; gap: var(--sp-1); margin-bottom: var(--sp-3); overflow-x: auto; scrollbar-width: none; }
.tabs::-webkit-scrollbar { display: none; }
.tab {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3); border: 1px solid var(--line); border-radius: var(--radius-pill);
    background: var(--paper); color: var(--ink-2);
    font-size: var(--text-xs); font-weight: 600; font-family: inherit; cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.tab em { font-style: normal; font-size: var(--text-xs); color: var(--ink-3); font-weight: 700; }
.tab.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }
.tab.on em { color: rgba(255, 253, 245, .82); }

.mf-panel { padding: var(--sp-hair) var(--sp-4); border: 1px solid var(--line); border-radius: var(--radius-12); background: var(--paper); }
.mf-center { padding: var(--sp-6) var(--sp-3); text-align: center; font-size: var(--text-xs); color: var(--ink-2); }
.mf-write {
    margin-left: var(--sp-2);
    padding: var(--sp-1) var(--sp-3);
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--brand);
    color: var(--paper);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
}
.mf-item {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    width: 100%;
    padding: var(--sp-4) 0;
    border: 0;
    background: none;
    text-align: left;
    font-family: inherit;
    cursor: pointer;
}
.mf-item + .mf-item { border-top: 1px dashed var(--line); }
.mf-item:hover .mf-subject { color: var(--brand-dark); }
.mf-top { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }

/* 动态正文：最多两行 */
.mf-post-text {
    flex: 1; min-width: 0;
    font-size: var(--text-sm); line-height: var(--leading-sm); color: var(--ink);
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}

/* 动态实拍缩略图 */
.mf-imgs { display: flex; gap: var(--sp-2); margin-top: var(--sp-1); }
.mf-imgs img { width: 92px; height: 92px; object-fit: cover; border-radius: var(--radius-12); display: block; }

/* 打卡行：左图右文；封面保持 1:1，不随文字列拉伸 */
.ck-row { flex-direction: row; align-items: flex-start; gap: var(--sp-3); }
.mf-cover {
    position: relative; width: 66px; height: 66px; flex-shrink: 0;
    border-radius: var(--radius-12); overflow: hidden; background: var(--brand-light);
    display: flex; align-items: center; justify-content: center;
}
.mf-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.mf-cover img.ic { width: 36px; height: 36px; object-fit: contain; opacity: .9; }
.mf-more {
    position: absolute; right: 4px; bottom: 4px;
    font-style: normal; font-size: var(--text-xs); font-weight: 700; color: #fff;
    background: rgba(60, 45, 20, .55); border-radius: var(--radius-6); padding: 1px var(--sp-1);
}
.mf-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
.mf-date { flex-shrink: 0; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); }
.mf-more-tag { color: var(--ink-2) !important; background: var(--line) !important; }
.mf-body.clamp2 { -webkit-line-clamp: 2; }
.mf-subject { flex: 1; min-width: 0; font-size: var(--text-xs); font-weight: 800; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mf-score { flex-shrink: 0; font-size: var(--text-xs); color: var(--brand-dark); }
.mf-state { flex-shrink: 0; font-size: var(--text-xs); font-weight: 700; color: var(--ink-2); border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 1px var(--sp-2); }
.mf-body {
    font-size: var(--text-xs);
    line-height: var(--leading-xs);
    color: var(--ink-2);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
}
.mf-tags { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
.mf-tags em { font-style: normal; font-size: var(--text-xs); font-weight: 700; color: var(--brand-dark); background: var(--brand-light); border-radius: var(--radius-6); padding: var(--sp-hair) var(--sp-2); }
.mf-foot { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); color: var(--ink-3); }
.mf-foot em { font-style: normal; }

/* ===== 编辑资料：预设九宫格 + 自定义上传 ===== */
/* ===== 编辑资料弹窗：预览 + 昵称一行，预设头像一排，自定义上传一块 ===== */
.pf-head { display: flex; align-items: flex-start; gap: var(--sp-4); }
.pf-preview { flex-shrink: 0; padding-top: var(--sp-5); }
.pf-nick { flex: 1; min-width: 0; }

.pf-section { margin-top: var(--sp-4); }
.pf-label {
    display: flex; align-items: baseline; justify-content: space-between;
    gap: var(--sp-2); margin-bottom: var(--sp-2);
    font-size: var(--text-xs); font-weight: 700; color: var(--ink);
}
.pf-hint { font-size: var(--text-xs); font-weight: 400; color: var(--ink-2); }

/* 预设头像：一行八款。
   选中态只用「贴着头像的一圈品牌色」，不要内边距——留出空隙会变成
   品牌圈 + 空隙 + 头像描边三圈叠在一起（2026-12-14 修）。
   按钮尺寸 = 头像 30 + 边框 2×2，边框盒模型下内容区正好等于头像，环贴边。 */
.pf-avatars { display: flex; justify-content: space-between; gap: var(--sp-1); }
.pf-av {
    flex: 0 0 auto;
    width: 34px; height: 34px;
    display: flex; align-items: center; justify-content: center;
    padding: 0; border: 2px solid transparent; background: none;
    border-radius: var(--radius-circle); cursor: pointer; line-height: 0;
    transition: border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.pf-av:hover { transform: translateY(-2px); }
.pf-av.on { border-color: var(--brand); }

/* 弹窗内表单间距收紧（label-position=top 后不需要 form-item 默认大间距） */
.pf-dialog :deep(.el-form-item) { margin-bottom: 0; }
.pf-dialog :deep(.el-dialog__body) { padding-top: var(--sp-2); }
.pf-dialog :deep(.el-form-item__label) { padding-bottom: var(--sp-2); font-size: var(--text-xs); font-weight: 700; }

/* ===== 福大认证信息卡 ===== */
.fzu-info { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-4); box-shadow: none; background: var(--page); }
.fzu-badge-big {
    font-size: var(--text-sm); padding: var(--sp-1) var(--sp-3); font-weight: 700;
    border-radius: var(--radius-sm); background: var(--brand-light); color: var(--ink-3);
    flex-shrink: 0;
}
.fzu-rows { flex: 1; display: flex; flex-direction: column; gap: var(--sp-2); }
.fzu-rows div { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--text-sm); }
.fzu-rows i { font-style: normal; color: var(--ink-2); width: 60px; flex-shrink: 0; }
.fzu-rows b { font-weight: 700; }

/* ===== 桌面适配（≥769）：卡片与工具放大一档，保持同一套交互 ===== */
@media (min-width: 769px) {
    .me-head { padding: var(--sp-4) 0 0; }
    .statrow { padding: var(--sp-5) 0 0; }
    .main-cards { gap: var(--sp-4); }
    .main-card { padding: var(--sp-4); }
    .tool-block { padding: var(--sp-4) var(--sp-4) var(--sp-3); }
    .tool-ico { width: 48px; height: 48px; }
    .tool-label { font-size: var(--text-xs); }
}
</style>
