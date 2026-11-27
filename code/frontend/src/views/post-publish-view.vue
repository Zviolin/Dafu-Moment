<template>
    <div class="page-wrap publish-post-page">
        <!-- 顶部栏：返回 / 标题 / 存草稿 -->
        <div class="topbar">
            <button class="icircle" aria-label="返回" @click="go_back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <b class="title">{{ edit_id ? '编辑动态' : '发布动态' }}</b>
            <button v-if="!edit_id" class="draft-btn" @click="save_draft">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 13h8M8 17h5" /></svg>
                存草稿
            </button>
        </div>

        <!-- 草稿提示条：检测到历史草稿时可恢复 -->
        <div v-if="draft_tip" class="draft-tip">
            <span>检测到上次保存的草稿，要继续编辑吗？</span>
            <div class="tip-ops">
                <button class="tip-btn on" @click="restore_draft">恢复</button>
                <button class="tip-btn" @click="discard_draft">忽略</button>
            </div>
        </div>

        <!-- 创作主卡：正文 + 图片 -->
        <section class="compose-card fade-up">
            <textarea
                v-model="form.content" class="compose-input" maxlength="500"
                placeholder="分享今天的干饭瞬间…"
            ></textarea>
            <div class="compose-meta">
                <span>{{ form.content.length }} / 500</span>
            </div>
            <!-- 媒体横条：首张即动态封面，左右箭头切换，末尾为添加入口 -->
            <div class="media-bar">
                <button class="nav-arrow" :disabled="!can_left" aria-label="上一张" @click="scroll_media(-1)">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
                </button>
                <div ref="media_track" class="pics" @scroll="on_media_scroll">
                    <div
                        v-for="(m, i) in media" :key="m.uid" class="p"
                        draggable="true"
                        :class="{ dragging: drag_index === i }"
                        @dragstart="on_drag_start(i)"
                        @dragover.prevent
                        @drop="on_drop(i)"
                        @dragend="drag_index = -1"
                    >
                        <journal-mini v-if="m.kind === 'journal'" :journal="m.journal" mode="image" :show-caption="false" />
                        <img v-else :src="m.url" alt="" draggable="false" />
                        <span v-if="i === 0" class="cover-tag">封面</span>
                        <span v-else class="order">{{ i + 1 }}</span>
                        <span class="del" @click.stop="remove_media(i)">×</span>
                        <span v-if="i > 0" class="move left" @click.stop="move_media(i, -1)">‹</span>
                        <span v-if="i < media.length - 1" class="move right" @click.stop="move_media(i, 1)">›</span>
                    </div>
                    <button v-if="media.length < 9" type="button" class="p add" @click="add_open = true">
                        <span class="plus">＋</span>
                        <i>添加图片</i>
                    </button>
                    <input ref="file_input" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="on_pick" />
                </div>
                <button class="nav-arrow" :disabled="!can_right" aria-label="下一张" @click="scroll_media(1)">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg>
                </button>
            </div>
        </section>

        <!-- 话题：横向 chips + 自定义 -->
        <section class="panel fade-up">
            <div class="panel-head"><b>话题</b><span>最多 8 个</span></div>
            <div class="chip-row">
                <span
                    v-for="t in TOPICS" :key="t" class="chip topic-chip" :class="{ on: form.topics.includes(t) }"
                    @click="toggle_topic(t)"
                >{{ t }}</span>
                <span
                    v-for="t in custom_topics" :key="t" class="chip topic-chip custom" :class="{ on: form.topics.includes(t) }"
                    @click="toggle_topic(t)"
                >{{ t }}</span>
            </div>
            <div class="topic-add">
                <input
                    v-model="topic_input" class="topic-input" type="text" maxlength="14"
                    placeholder="自定义话题，如「宿舍夜宵」" @keyup.enter="add_topic"
                />
                <button class="topic-add-btn" type="button" @click="add_topic">添加</button>
            </div>
        </section>

        <!-- 引用：店铺 + 打卡/点评/手账 -->
        <section class="panel fade-up">
            <div class="panel-head"><b>引用</b><span>店铺最多 5 个 · 内容最多 1 个</span></div>
            <div class="ref-actions">
                <button type="button" class="ref-add" :class="{ on: form.links.length }" @click="open_shop_picker">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                    店铺
                </button>
                <button type="button" class="ref-add" :class="{ on: !!quote }" @click="open_quote">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                    打卡 / 点评
                </button>
            </div>

            <!-- 已选店铺 -->
            <div v-if="form.links.length" class="link-chips">
                <span v-for="l in form.links" :key="`${l.kind}_${l.id}`" class="chip link-chip">
                    {{ link_label(l.kind) }} · {{ l.name }}
                    <i class="x" @click="remove_link(l)">×</i>
                </span>
            </div>
            <!-- 已选内容引用 -->
            <span v-if="quote" class="chip link-chip quote-chip">
                {{ link_label(quote.kind) }} · {{ quote.name }}
                <i class="x" @click="clear_quote">×</i>
            </span>
        </section>

        <!-- 可见范围：分段控件 -->
        <section class="panel fade-up">
            <div class="panel-head"><b>谁能看</b><span>随时可以修改</span></div>
            <div class="vis-seg">
                <button
                    v-for="v in VISIBILITY" :key="v.key" :class="{ on: form.visibility === v.key }"
                    @click="form.visibility = v.key"
                >{{ v.name }}</button>
            </div>
        </section>

        <!-- 底部发布条 -->
        <div class="pubbar">
            <button class="pub-btn" :disabled="publishing" @click="do_publish">
                {{ publishing ? (edit_id ? '保存中…' : '发布中…') : (edit_id ? '保存修改' : '发布') }}
            </button>
        </div>

        <!-- 添加图片：先选择来源，再进入本地相册或手账列表 -->
        <el-dialog v-model="add_open" title="添加图片" width="min(320px, 92vw)">
            <button type="button" class="add-opt" @click="pick_local">
                <span class="add-opt-icon">＋</span>
                <span class="add-opt-main"><b>本地图片</b><i>从相册选择照片</i></span>
            </button>
            <button type="button" class="add-opt" @click="pick_journal">
                <span class="add-opt-icon">▤</span>
                <span class="add-opt-main"><b>我的手账</b><i>选择一篇手账作为图片</i></span>
            </button>
        </el-dialog>

        <!-- 店铺引用弹窗：独立搜索界面 + 多选，已选项置顶 -->
        <el-dialog v-model="shop_open" title="引用店铺" width="min(480px, 92vw)">
            <div v-if="form.links.length" class="shop-selected">
                <div class="shop-selected-head">已选 {{ form.links.length }}/5</div>
                <div class="link-chips">
                    <span v-for="l in form.links" :key="`${l.kind}_${l.id}`" class="chip link-chip">
                        {{ link_label(l.kind) }} · {{ l.name }}
                        <i class="x" @click="remove_link(l)">×</i>
                    </span>
                </div>
            </div>
            <div class="shop-search">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                <input ref="link_input_ref" v-model="keyword" type="text" placeholder="搜索食堂 / 档口 / 菜品" @input="on_search" />
            </div>
            <div class="shop-list">
                <template v-if="!keyword.trim()">
                    <div v-if="quick_shops.length" class="link-group-title">最近打卡 / 我的收藏</div>
                    <button
                        v-for="item in quick_shops" :key="`q_${item.kind}_${item.id}`" type="button"
                        class="shop-item" :class="{ on: is_selected(item) }" @click="toggle_shop(item)"
                    >
                        <span class="chip">{{ link_label(item.kind) }}</span>
                        <span class="link-main"><b>{{ item.name }}</b><i>{{ item.sub }}</i></span>
                        <span class="shop-check">{{ is_selected(item) ? '✓' : '＋' }}</span>
                    </button>
                    <div v-if="!quick_shops.length" class="link-empty">输入关键词查找食堂 / 档口 / 菜品</div>
                </template>
                <template v-else>
                    <button
                        v-for="item in search_results" :key="`${item.kind}_${item.id}`" type="button"
                        class="shop-item" :class="{ on: is_selected(item) }" @click="toggle_shop(item)"
                    >
                        <span class="chip">{{ link_label(item.kind) }}</span>
                        <span class="link-main"><b>{{ item.name }}</b><i>{{ item.sub }}</i></span>
                        <span class="shop-check">{{ is_selected(item) ? '✓' : '＋' }}</span>
                    </button>
                    <div v-if="!search_results.length" class="link-empty">没有找到匹配的店铺</div>
                </template>
            </div>
            <template #footer>
                <el-button type="primary" @click="shop_open = false">完成</el-button>
            </template>
        </el-dialog>

        <!-- 引用选择弹窗：我的公开打卡 / 已发布点评 -->
        <el-dialog v-model="quote_open" title="引用我的内容" width="min(420px, 92vw)">
            <div class="q-tabs">
                <button :class="{ on: quote_tab === 'checkin' }" @click="quote_tab = 'checkin'">我的打卡</button>
                <button :class="{ on: quote_tab === 'review' }" @click="quote_tab = 'review'">我的点评</button>
            </div>
            <div v-if="quote_loading" class="q-empty">加载中…</div>
            <div v-else-if="quote_tab === 'checkin'" class="q-list">
                <button
                    v-for="c in my_checkins" :key="c.id" class="q-item"
                    @click="pick_quote({ kind: 'checkin', id: c.id, name: `${c.canteenName} · ${c.checkinDate} 打卡` })"
                >
                    <b>{{ c.canteenName }}</b>
                    <span>{{ c.checkinDate }}</span>
                </button>
                <div v-if="!my_checkins.length" class="q-empty">没有可引用的公开打卡</div>
            </div>
            <div v-else class="q-list">
                <button
                    v-for="r in my_reviews" :key="r.id" class="q-item"
                    @click="pick_quote({ kind: 'review', id: r.id, name: r.subjectName || '我的点评' })"
                >
                    <b>{{ r.subjectName || '我的点评' }}</b>
                    <span>★ {{ fmt_score(r.overallScore) }}</span>
                </button>
                <div v-if="!my_reviews.length" class="q-empty">还没有已发布的点评</div>
            </div>
        </el-dialog>

        <!-- 手账选择弹窗：选中后作为一张图片加入媒体序列 -->
        <el-dialog v-model="journal_open" title="添加手账图片" width="min(420px, 92vw)">
            <div v-if="journal_loading" class="q-empty">加载中…</div>
            <div v-else class="q-list">
                <button
                    v-for="j in my_journals" :key="j.id" class="q-item"
                    @click="add_journal(j)"
                >
                    <b>{{ j.title || '美食手账' }}</b>
                    <span>{{ j.date }} · {{ (j.layout || []).length }} 个元素</span>
                </button>
                <div v-if="!my_journals.length" class="q-empty">还没有制作手账，去「足迹与手账」做一张</div>
            </div>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 发动态（/post-publish）：对齐 P10a 原型
 * - 正文 textarea（500 字计数）、图片九宫格上传（api_upload.image，失败本地预览占位）
 * - 话题：6 个预设 + 手动自定义（去重、最多 8 个，后端再次规范化）
 * - 关联点位/菜品：api_content.search_all 搜索多选，展示为可删 chips
 * - 可见范围（公开/仅关注）；存草稿（后端 /me/drafts）+ 恢复提示
 * - 发布成功 → 新动态详情（真实写入 post 表，落地即可继续评论互动）
 */
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_content, api_upload, api_post, api_checkin, api_review, api_journal, api_favorite, api_draft } from '../api';
import { invalidate_page } from '../utils/page-cache';
import { compress_image } from '../utils/compress';
import { fmt_score } from '../utils/format';
import JournalMini from '../components/journal-mini.vue';

const route = useRoute();
const router = useRouter();

/** 话题候选（贴合原型与校园场景） */
const TOPICS = ['#下午茶#', '#糖水局#', '#深夜食堂#', '#排队实录#', '#食堂测评#', '#甜品雷达#'];
/** 可见范围定义（与后端 post.visibility 1/2/3 对应） */
const VISIBILITY = [
    { key: 'public', name: '公开' },
    { key: 'follow', name: '仅关注' },
    { key: 'private', name: '仅自己可见' },
];
const VIS_VALUE = { public: 1, follow: 2, private: 3 };

const DRAFT_TYPE_POST = 2; // 后端 draft_type：2=动态草稿
const edit_id = ref(0);
const draft_id = ref(0); // 后端草稿数字 id；0 表示尚未存草稿
/** 话题数量上限（与后端 normalize_topics 保持一致） */
const TOPICS_MAX = 8;
/** 话题名（去掉 # 后）最大字数 */
const TOPIC_NAME_MAX = 12;

const form = reactive({
    content: '',
    topics: [],
    links: [],
    visibility: 'public',
});
const publishing = ref(false);
const draft_tip = ref(false);

/* 引用块：动态可引用自己的一条公开打卡或已发布点评（店铺在引用面板中单独选择） */
const quote = ref(null); // {kind:'checkin'|'review', id, name}
const quote_open = ref(false);
const quote_tab = ref('checkin');
const quote_loading = ref(false);
const my_checkins = ref([]);
const my_reviews = ref([]);

/**
 * 打开引用选择弹窗并拉取可选内容（打卡 / 点评）
 */
async function open_quote() {
    quote_open.value = true;
    if (quote_loading.value) return;
    quote_loading.value = true;
    try {
        await load_quote_options();
    } finally {
        quote_loading.value = false;
    }
}

/**
 * 拉取我的可引用内容：公开打卡、已发布点评
 */
async function load_quote_options() {
    try {
        const [cs, rs] = await Promise.all([
            api_checkin.list({ page: 1, size: 20 }),
            api_review.my_reviews(),
        ]);
        // 仅公开打卡可被引用（私密打卡他人点击会 403，引用没有意义）
        my_checkins.value = (cs.list || []).filter((c) => Number(c.visibility) === 1);
        my_reviews.value = (Array.isArray(rs) ? rs : []).filter((r) => Number(r.status) === 0);
    } catch { /* 拦截器已提示 */ }
}

/**
 * 选中引用对象
 * @param {{kind:string,id:number,name:string}} item
 */
function pick_quote(item) {
    quote.value = item;
    quote_open.value = false;
}

/**
 * 取消引用
 */
function clear_quote() {
    quote.value = null;
}

/* ================= 媒体区：图片 + 手账，统一排序 ================= */

/** 媒体列表：{uid, kind:'image'|'journal', key/url/local 或 id/name/journal} */
const media = ref([]);
const drag_index = ref(-1);
const media_track = ref(null);
const can_left = ref(false);
const can_right = ref(false);
let uid_seq = 1;

/**
 * 更新媒体横条左右箭头的可用状态（首张禁用左箭头，末张禁用右箭头）
 */
function update_arrows() {
    const el = media_track.value;
    if (!el) { can_left.value = false; can_right.value = false; return; }
    can_left.value = el.scrollLeft > 2;
    can_right.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
}

/**
 * 媒体横条滚动一屏（左右切换按钮）
 * @param {number} dir -1 左 / 1 右
 */
function scroll_media(dir) {
    const el = media_track.value;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.7), behavior: 'smooth' });
}

/**
 * 横条滚动事件：同步箭头状态
 */
function on_media_scroll() {
    update_arrows();
}

/**
 * 生成媒体项稳定 key
 * @returns {string}
 */
function next_uid() {
    uid_seq += 1;
    return `m${uid_seq}`;
}

/**
 * 添加手账到图片序列（与普通图片同尺寸展示）
 * @param {Object} j 手账记录
 */
function add_journal(j) {
    if (media.value.length >= 9) {
        ElMessage.warning('最多添加 9 张图片');
        return;
    }
    if (media.value.some((m) => m.kind === 'journal' && String(m.id) === String(j.id))) {
        ElMessage.info('这篇手账已经添加了');
        return;
    }
    media.value.push({
        uid: next_uid(),
        kind: 'journal',
        id: j.id,
        name: j.title || '美食手账',
        journal: {
            bg: Number(j.bg) || 0,
            bg_src: j.bg_src || null,
            cover: j.cover || null,
            date: j.date,
            layout: Array.isArray(j.layout) ? j.layout : [],
        },
    });
    journal_open.value = false;
    ElMessage.success('手账已加入图片');
}

/**
 * 移除媒体项
 * @param {number} i
 */
function remove_media(i) {
    const m = media.value[i];
    if (m?.kind === 'image' && m.local && String(m.url).startsWith('blob:')) {
        URL.revokeObjectURL(m.url);
    }
    media.value.splice(i, 1);
}

/**
 * 拖动开始：记录源位置
 * @param {number} i
 */
function on_drag_start(i) {
    drag_index.value = i;
}

/**
 * 左右移动一格（触摸设备上也可调整顺序）
 * @param {number} i
 * @param {number} dir -1 左 / 1 右
 */
function move_media(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= media.value.length) return;
    const arr = [...media.value];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    media.value = arr;
}

/**
 * 拖到目标位置：按新顺序插入
 * @param {number} i
 */
function on_drop(i) {
    const from = drag_index.value;
    drag_index.value = -1;
    if (from < 0 || from === i) return;
    const arr = [...media.value];
    const [item] = arr.splice(from, 1);
    arr.splice(i, 0, item);
    media.value = arr;
}

/* 添加图片来源选择 */
const add_open = ref(false);
const file_input = ref(null);

/**
 * 选择本地图片：关闭来源弹窗后触发文件选择
 */
function pick_local() {
    add_open.value = false;
    nextTick(() => file_input.value?.click());
}

/**
 * 选择手账：关闭来源弹窗后打开手账列表
 */
function pick_journal() {
    add_open.value = false;
    open_journal_picker();
}

/* 手账选择弹窗 */
const journal_open = ref(false);
const journal_loading = ref(false);
const my_journals = ref([]);

/**
 * 打开手账选择弹窗并加载我的手账
 */
async function open_journal_picker() {
    if (media.value.length >= 9) {
        ElMessage.warning('最多添加 9 张图片');
        return;
    }
    journal_open.value = true;
    if (my_journals.value.length || journal_loading.value) return;
    journal_loading.value = true;
    try {
        const list = await api_journal.list();
        my_journals.value = Array.isArray(list) ? list : [];
    } catch { /* 拦截器已提示 */ } finally {
        journal_loading.value = false;
    }
}

/**
 * 从「手账详情 → 转为社区帖子草稿」进入时，自动把手账加入图片序列
 * @param {string} id
 */
async function preselect_journal(id) {
    try {
        const list = await api_journal.list();
        const hit = (Array.isArray(list) ? list : []).find((j) => String(j.id) === String(id));
        if (hit) add_journal(hit);
    } catch { /* 忽略：用户仍可手动添加手账 */ }
}

// 自定义话题输入框 + 已自定义话题（不在预设列表里的）
const topic_input = ref('');
const custom_topics = computed(() => form.topics.filter((t) => !TOPICS.includes(t)));

const keyword = ref('');
const shop_open = ref(false);
const search_results = ref([]);
const quick_shops = ref([]); // 未输入时的快捷选择：最近打卡 + 收藏的食堂
const link_input_ref = ref(null);
let search_timer = null;
let quick_loaded = false;

/**
 * 打开店铺引用弹窗（独立搜索界面，支持多选）
 */
function open_shop_picker() {
    shop_open.value = true;
    load_quick_shops();
    nextTick(() => link_input_ref.value?.focus());
}

/**
 * 判断店铺是否已选
 * @param {Object} item
 * @returns {boolean}
 */
function is_selected(item) {
    return form.links.some((l) => l.kind === item.kind && String(l.id) === String(item.id));
}

/**
 * 多选店铺：已选则取消，未选则加入（上限 5 个）
 * @param {Object} item
 */
function toggle_shop(item) {
    const i = form.links.findIndex((l) => l.kind === item.kind && String(l.id) === String(item.id));
    if (i >= 0) {
        form.links.splice(i, 1);
        return;
    }
    if (form.links.length >= 5) {
        ElMessage.warning('最多引用 5 个店铺');
        return;
    }
    form.links.push({ kind: item.kind, id: String(item.id), name: item.name });
}

/**
 * 快捷店铺：最近打卡去重 + 收藏的食堂（打开面板即可直接选，不必先输入关键词）
 */
async function load_quick_shops() {
    if (quick_loaded) return;
    quick_loaded = true;
    try {
        const [ck, favs] = await Promise.all([
            api_checkin.list({ page: 1, size: 20 }),
            api_favorite.mine(),
        ]);
        const list = [];
        const seen = new Set();
        for (const c of (ck.list || [])) {
            const key = `c_${c.canteenId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            list.push({ kind: 'canteen', id: String(c.canteenId), name: c.canteenName, sub: '最近打卡' });
        }
        for (const f of (Array.isArray(favs) ? favs : [])) {
            if (Number(f.subject_type) !== 2) continue;
            const key = `c_${f.subject_id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            list.push({ kind: 'canteen', id: String(f.subject_id), name: f.subject_name || '收藏的食堂', sub: '我的收藏' });
        }
        quick_shops.value = list.slice(0, 8);
    } catch { quick_shops.value = []; }
}

/**
 * 返回点评圈
 */
function go_back() {
    // 优先走浏览器后退：才能命中列表页缓存与滚动位置还原；直接打开时回落到社区
    if (window.history.state && window.history.state.back) router.back();
    else router.push('/circle');
}

/**
 * 选择图片：压缩 → 上传（失败回落本地 blob 预览占位）
 * @param {Event} e
 */
async function on_pick(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    // 支持一次选择多张，按选择顺序依次上传
    for (const file of files) {
        if (media.value.length >= 9) {
            ElMessage.warning('最多添加 9 张图片');
            break;
        }
        if (file.size > 3 * 1024 * 1024) {
            ElMessage.warning(`${file.name} 超过 3MB，已跳过`);
            continue;
        }
        try {
            const blob = await compress_image(file);
            try {
                const fd = new FormData();
                fd.append('file', blob, 'upload.jpg');
                fd.append('scene', 'review');
                const data = await api_upload.image(fd);
                media.value.push({
                    uid: next_uid(), kind: 'image', key: data.objectKey,
                    url: data.url || `/img/${data.objectKey}`, local: false,
                });
            } catch {
                // 上传失败：本地预览占位，发布时仅作展示
                media.value.push({
                    uid: next_uid(), kind: 'image', key: null,
                    url: URL.createObjectURL(blob), local: true,
                });
            }
        } catch { /* 压缩失败静默 */ }
    }
}

/**
 * 话题选中/取消
 * @param {string} t
 */
function toggle_topic(t) {
    const i = form.topics.indexOf(t);
    if (i >= 0) form.topics.splice(i, 1);
    else form.topics.push(t);
}

/**
 * 手动添加自定义话题：统一 #xxx# 形态、去重、上限 8 个
 */
function add_topic() {
    // 去掉用户输入的首尾空白与 # / ＃，限制话题名 12 字
    const name = String(topic_input.value || '').replace(/[#＃]/g, '').trim().slice(0, TOPIC_NAME_MAX);
    if (!name) {
        ElMessage.warning('请输入话题名');
        return;
    }
    const tag = `#${name}#`;
    if (form.topics.includes(tag)) {
        ElMessage.info('这个话题已经添加了');
        topic_input.value = '';
        return;
    }
    if (form.topics.length >= TOPICS_MAX) {
        ElMessage.warning(`最多添加 ${TOPICS_MAX} 个话题`);
        return;
    }
    form.topics.push(tag);
    topic_input.value = '';
    ElMessage.success(`已添加话题「${tag}」`);
}

/**
 * 搜索关联点位/菜品（300ms 防抖，调统一搜索接口）
 */
function on_search() {
    clearTimeout(search_timer);
    const q = keyword.value.trim();
    if (!q) {
        search_results.value = [];
        return;
    }
    search_timer = setTimeout(async () => {
        try {
            const d = await api_content.search_all(q);
            // /search 返回 {points, stations, dishes} 三分组（与 search-view 口径一致）
            // kind 统一为 canteen / station / dish，id 用纯数字；sub 为副标题，便于区分同名店铺
            const rows = [
                ...(d.points || []).map((p) => ({
                    kind: 'canteen', id: String(p.id), name: p.name,
                    sub: p.location || `${p.station_count || 0} 个档口`,
                })),
                ...(d.stations || []).map((s) => ({
                    kind: 'station', id: String(s.id), name: s.name,
                    sub: [s.canteen_name, s.category].filter(Boolean).join(' · ') || '档口',
                })),
                ...(d.dishes || []).map((x) => ({
                    kind: 'dish', id: String(x.id), name: x.name,
                    sub: [x.station_name, x.canteen_name].filter(Boolean).join(' · ') || '菜品',
                })),
            ];
            // 已选项保留在结果中（用勾选标记），便于直接取消选择
            search_results.value = rows.slice(0, 8);
        } catch { /* 拦截器已提示 */ }
    }, 300);
}

/**
 * 移除关联（同类型同 id 才视为同一条，避免食堂 1 与档口 1 互相误删）
 * @param {Object} l
 */
function remove_link(l) {
    form.links = form.links.filter((x) => !(x.kind === l.kind && String(x.id) === String(l.id)));
}

/**
 * 店铺引用类型中文文案
 * @param {string} kind
 * @returns {string}
 */
function link_label(kind) {
    if (kind === 'canteen' || kind === '食堂' || kind === '点位') return '食堂';
    if (kind === 'station' || kind === '档口') return '档口';
    if (kind === 'dish' || kind === '菜品') return '菜品';
    if (kind === 'checkin') return '打卡';
    if (kind === 'review') return '点评';
    return kind || '关联';
}

/**
 * 存草稿（后端 /me/drafts）：图片仅保留已上传的 objectKey；payload 为唯一快照
 */
async function save_draft() {
    const payload = {
        content: form.content,
        topics: form.topics,
        links: form.links,
        quote: quote.value,
        visibility: form.visibility,
        media: media.value,
        images: media.value.filter((m) => m.kind === 'image' && m.key).map((m) => m.key),
    };
    try {
        if (Number(draft_id.value) > 0) {
            await api_draft.update(Number(draft_id.value), DRAFT_TYPE_POST, payload);
        } else {
            const created = await api_draft.create(DRAFT_TYPE_POST, payload);
            draft_id.value = Number(created && created.id) || 0;
        }
        draft_tip.value = true;
        ElMessage.success('已存入草稿箱');
    } catch { /* 拦截器已提示 */ }
}

/**
 * 恢复草稿：按草稿 id 从后端回读 payload，再回填正文/话题/关联/可见范围与已上传图片
 */
async function restore_draft() {
    if (Number(draft_id.value) <= 0) { draft_tip.value = false; return; }
    try {
        const d = await api_draft.get(Number(draft_id.value));
        if (d && d.payload) apply_payload(d.payload);
    } catch { /* 拦截器已提示 */ }
    draft_tip.value = false;
}

/**
 * 忽略草稿：调后端删除草稿并清掉提示（不删本地假数据，因为草稿已从 localStorage 移除）
 */
async function discard_draft() {
    if (Number(draft_id.value) > 0) {
        try { await api_draft.remove(Number(draft_id.value)); } catch { /* 拦截器已提示 */ }
    }
    draft_id.value = 0;
    draft_tip.value = false;
}

/**
 * 发布：真实写入 post 表（分享任务据此计数）
 * 仅提交上传成功的 objectKey；上传失败的本地占位图不写库
 */
async function do_publish() {
    // 媒体：手账图 + 上传成功的普通图片；上传失败的本地占位不写库
    const media_payload = media.value
        .filter((m) => m.kind === 'journal' || (m.key && !m.local))
        .map((m) => (m.kind === 'journal'
            ? { kind: 'journal', id: m.id, name: m.name, journal: m.journal }
            : { kind: 'image', key: m.key }));
    if (!form.content.trim() && media_payload.length === 0) {
        ElMessage.warning('写点什么或成功上传一张图再发布吧');
        return;
    }
    if (!form.content.trim() && media.value.length && !media_payload.length) {
        ElMessage.warning('图片上传未成功，请重试或只发文字');
        return;
    }
    publishing.value = true;
    try {
        // 引用项并入 links：后端按 kind 校验归属并回填展示名
        const links = [...form.links];
        if (quote.value) {
            links.push({
                kind: quote.value.kind,
                id: String(quote.value.id),
                name: quote.value.name,
            });
        }
        const body = {
            content: form.content.trim(),
            media: media_payload,
            images: media_payload.filter((m) => m.kind === 'image').map((m) => m.key),
            topics: form.topics.slice(0, TOPICS_MAX),
            links,
            visibility: VIS_VALUE[form.visibility] || 1,
        };
        if (edit_id.value) {
            await api_post.update(edit_id.value, body);
            ElMessage.success('动态已更新');
            invalidate_page('/circle');
            router.push(`/post/p-${edit_id.value}`);
        } else {
            const created = await api_post.create(body);
            const new_id = Number(created && created.id) || 0;
            // 发布后直接落到新动态详情，评论输入条即刻可用，省掉再找帖子的一步
            ElMessage.success(new_id ? '发布成功，去评论区和同学聊聊吧' : '发布成功，已发布到社区');
            invalidate_page('/circle');
            invalidate_page('/drafts');
            if (new_id) invalidate_page(`/post/p-${new_id}`);
            router.push(new_id ? `/post/p-${new_id}` : '/circle');
        }
        // 发布成功后：删除对应后端草稿并清掉恢复提示
        if (Number(draft_id.value) > 0) {
            try { await api_draft.remove(Number(draft_id.value)); } catch { /* 拦截器已提示 */ }
            draft_id.value = 0;
        }
        draft_tip.value = false;
    } finally {
        publishing.value = false;
    }
}

onMounted(async () => {
    // 编辑已有动态
    if (route.query.edit) {
        edit_id.value = Number(route.query.edit) || 0;
        if (edit_id.value) await load_edit_post(edit_id.value);
    } else if (route.query.draftId) {
        // 从草稿箱继续编辑：按 id 从后端回读
        await load_draft_by_id(String(route.query.draftId));
    } else {
        // 进入页面时检测最近一条后端草稿，展示恢复提示
        await load_latest_draft_tip();
    }
    // 从手账详情「转为社区帖子草稿」进入：自动把手账加入图片序列
    if (route.query.from === 'journal' && route.query.journalId) {
        await preselect_journal(String(route.query.journalId));
    }
    nextTick(update_arrows);
    window.addEventListener('resize', update_arrows);
});

/**
 * 编辑回填：正文 / 媒体 / 话题 / 店铺引用 / 打卡或点评引用 / 可见范围
 * @param {number} id
 */
async function load_edit_post(id) {
    try {
        const p = await api_post.get(id);
        form.content = p.content || '';
        form.topics = Array.isArray(p.topics) ? p.topics : [];
        form.visibility = { 1: 'public', 2: 'follow', 3: 'private' }[Number(p.visibility) || 1] || 'public';
        media.value = (p.media || []).map((m) => (m.kind === 'journal'
            ? { uid: next_uid(), kind: 'journal', id: m.id, name: m.name, journal: m.journal }
            : { uid: next_uid(), kind: 'image', key: m.key, url: `/img/${m.key}`, local: false }));
        const links = Array.isArray(p.links) ? p.links : [];
        form.links = links
            .filter((l) => !['checkin', 'review', 'journal'].includes(l.kind))
            .map((l) => ({ kind: String(l.kind), id: String(l.id), name: l.name }));
        const q = links.find((l) => l.kind === 'checkin' || l.kind === 'review');
        quote.value = q ? { kind: q.kind, id: Number(q.id) || q.id, name: q.name } : null;
    } catch { /* 拦截器已提示 */ }
}

/**
 * 从草稿箱回填指定草稿
 * @param {string} id
 */
async function load_draft_by_id(id) {
    const did = Number(id) || 0;
    if (did <= 0) return;
    try {
        const d = await api_draft.get(did);
        if (!d || !d.payload) return;
        draft_id.value = did;
        apply_payload(d.payload);
    } catch { /* 拦截器已提示 */ }
}

/**
 * 进入发布页时读最近一条草稿，供「恢复」提示使用（不自动回填，避免覆盖当前输入）
 */
async function load_latest_draft_tip() {
    try {
        const data = await api_draft.list();
        const list = Array.isArray(data && data.list) ? data.list : [];
        const latest = list.find((d) => Number(d.draft_type) === DRAFT_TYPE_POST) || list[0];
        if (latest) {
            draft_id.value = Number(latest.id) || 0;
            draft_tip.value = draft_id.value > 0;
        }
    } catch { draft_tip.value = false; }
}

/**
 * 把草稿 payload 回填到表单
 * @param {Object} d
 */
function apply_payload(d) {
    form.content = d.content || '';
    form.topics = d.topics || [];
    form.links = d.links || [];
    quote.value = d.quote && ['checkin', 'review'].includes(d.quote.kind) ? d.quote : null;
    form.visibility = d.visibility || 'public';
    const saved = Array.isArray(d.media)
        ? d.media
        : (d.images || []).map((p) => ({ kind: 'image', key: p.key, url: p.url, local: false }));
    media.value = saved.map((m) => ({ ...m, uid: next_uid() }));
}

onBeforeUnmount(() => {
    clearTimeout(search_timer);
    window.removeEventListener('resize', update_arrows);
});

// 媒体增删 / 排序后同步箭头可用状态
watch(media, () => nextTick(update_arrows), { deep: true });
</script>

<style scoped>
/* 顶部栏：返回 + 标题 + 存草稿 */
.topbar { display: flex; align-items: center; justify-content: space-between; padding: var(--sp-2) 0 var(--sp-1); }
.title { font-size: var(--text-base); font-weight: 700; }
.draft-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--ink-3);
    background: var(--paper);
    border: 1px solid var(--line);
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out);
}
.draft-btn:hover { background: #FBF3DC; }

/* 草稿提示条 */
.draft-tip {
    margin-top: var(--sp-3);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    font-size: var(--text-xs);
    color: var(--ink-2);
}
.tip-ops { display: flex; gap: var(--sp-2); flex-shrink: 0; }
.tip-btn {
    font-size: var(--text-xs);
    font-weight: 700;
    padding: var(--sp-1) var(--sp-3);
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    background: var(--paper);
    color: var(--ink-2);
    cursor: pointer;
}
.tip-btn.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }

/* 图片九宫格 */
.pics { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-3); padding-top: var(--sp-4); }
.p { position: relative; width: 100%; aspect-ratio: 1 / 1; border-radius: var(--radius); overflow: hidden; }
.p img { width: 100%; height: 100%; object-fit: cover; display: block; }
.p .del {
    position: absolute;
    top: 3px; right: 3px;
    width: 17px; height: 17px;
    border-radius: var(--radius-circle);
    background: rgba(58, 46, 26, .62);
    color: var(--paper);
    font-size: var(--text-xs);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
.p.add {
    border: 1.5px dashed #D8CBB0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--text-2xl);
    color: #D8CBB0;
    font-weight: 300;
    cursor: pointer;
    transition: border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.p.add:hover { border-color: var(--brand); color: var(--brand); }

/* 正文输入 */
.body-input { margin-top: var(--sp-4); }
.body-input textarea {
    width: 100%;
    height: 118px;
    border: none;
    background: transparent;
    resize: none;
    font-family: inherit;
    font-size: var(--text-sm);
    color: var(--ink);
    outline: none;
    line-height: var(--leading-sm);
}
.body-input textarea::placeholder { color: #8A7A5E; }
.cnt { text-align: right; font-size: var(--text-xs); color: var(--ink-2); }

/* 分组行：模块间距 32px 节奏 */
.sec-row { margin-top: var(--sp-6); }
.row-title { font-size: var(--text-sm); font-weight: 700; margin-bottom: var(--sp-3); }
.row-title .hint { font-size: var(--text-xs); color: var(--ink-2); font-weight: 400; margin-left: var(--sp-2); }
.chip-row { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
.topic-chip { cursor: pointer; padding: var(--sp-2) var(--sp-3); font-size: var(--text-xs); transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out); }
.topic-chip.on { background: var(--ink); color: var(--paper); }
/* 自定义话题：虚线描边区分预设 */
.topic-chip.custom { border-style: dashed; }
/* 自定义话题输入行 */
.topic-add { display: flex; gap: var(--sp-2); margin-top: var(--sp-3); }
.topic-input {
    flex: 1; min-width: 0; height: 34px;
    border: 1px solid var(--line); border-radius: var(--radius-sm);
    background: var(--paper); padding: 0 var(--sp-3);
    font-size: var(--text-xs); color: var(--ink); outline: none; font-family: inherit;
}
.topic-input::placeholder { color: var(--ink-2); }
.topic-input:focus { border-color: var(--brand); }
.topic-add-btn {
    flex: none; padding: 0 var(--sp-4); height: var(--control-height-sm);
    border-radius: var(--radius-sm); border: 1px solid var(--line);
    background: var(--brand); color: var(--paper); font-size: var(--text-xs); font-weight: 700; cursor: pointer;
}

/* 关联选择器：表单内的「添加」触发器（虚线可点），不是搜索栏；候选在浮层里筛选 */
.link-box { position: relative; }
.link-pick {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    height: 38px; padding: 0 var(--sp-4);
    border: 1px dashed var(--line); border-radius: var(--radius-sm);
    background: transparent; color: var(--ink-2);
    font-size: var(--text-xs); font-family: inherit; cursor: pointer;
    transition: border-color var(--dur-page) var(--ease-out), color var(--dur-page) var(--ease-out), background var(--dur-page) var(--ease-out);
}
.link-pick:hover { border-color: var(--brand); color: var(--brand-dark); background: var(--paper); }
.link-pick.open { border-style: solid; border-color: var(--brand); color: var(--brand-dark); background: var(--paper); }
/* 候选面板：内联展开（不悬空遮挡已选 chips），展开时把下方内容自然推下去 */
.link-panel {
    margin-top: var(--sp-2);
    padding: var(--sp-2);
    max-height: 260px;
    overflow: auto;
    animation: fade-in var(--dur-base) var(--ease-out) both;
}
.link-filter-bar {
    display: flex; align-items: center; gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-2) var(--sp-3);
    margin-bottom: var(--sp-2);
    color: var(--ink-2);
    border-bottom: 1px solid var(--line);
}
.link-filter {
    flex: 1; min-width: 0; height: 24px;
    border: 0; background: transparent; outline: none;
    font-size: var(--text-xs); font-family: inherit; color: var(--ink);
}
.link-filter::placeholder { color: var(--ink-2); }
.link-empty { padding: var(--sp-4) var(--sp-2) var(--sp-4); text-align: center; font-size: var(--text-xs); color: var(--ink-2); }
.link-item {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: var(--text-xs);
}
.link-item:hover { background: #FBF3DC; }
.link-item b { font-weight: 700; }
.link-chips { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-3); }
.link-chip { display: inline-flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); font-size: var(--text-xs); }
.link-chip .x { font-style: normal; cursor: pointer; font-size: var(--text-xs); line-height: 1; opacity: .7; }
.link-chip .x:hover { opacity: 1; }

/* 引用我的打卡 / 点评 */
.quote-box { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
/* 引用选择弹窗 */
.q-tabs { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.q-tabs button {
    flex: 1; height: var(--control-height-sm); border: 1px solid var(--line); border-radius: var(--radius-sm);
    background: var(--page); color: var(--ink-2); font-size: var(--text-xs); font-weight: 600; cursor: pointer;
}
.q-tabs button.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }
.q-list { display: flex; flex-direction: column; gap: var(--sp-hair); max-height: 320px; overflow: auto; }
.q-item {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
    width: 100%; padding: var(--sp-3) var(--sp-3); border: 0; border-radius: var(--radius-sm);
    background: transparent; text-align: left; cursor: pointer;
}
.q-item + .q-item { border-top: 1px solid var(--line); }
.q-item:hover { background: var(--brand-light); }
.q-item b { font-size: var(--text-xs); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-item span { flex-shrink: 0; font-size: var(--text-xs); color: var(--ink-2); }
.q-empty { padding: var(--sp-6) 0; text-align: center; font-size: var(--text-xs); color: var(--ink-2); }

/* 手账引用展示方式切换 */
.quote-style { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-3); }
.quote-style > span { font-size: var(--text-xs); color: var(--ink-2); }
.quote-style button {
    height: var(--control-height-sm); padding: 0 var(--sp-4);
    border: 1px solid var(--line); border-radius: var(--radius-pill);
    background: var(--paper); color: var(--ink-2);
    font-size: var(--text-xs); font-weight: 600; cursor: pointer;
}
.quote-style button.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }

/* 可见范围 */
.vis-row { display: flex; gap: var(--sp-3); }
.vis-btn {
    font-size: var(--text-xs);
    font-weight: 700;
    padding: var(--sp-2) var(--sp-5);
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    background: var(--paper);
    color: var(--ink-2);
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.vis-btn.on { background: var(--brand); border-color: var(--brand); color: var(--paper); }

/* 底部发布条：抬升至 tabbar 上方（tabbar 高约 62px），避免被盖住 */
.publish-post-page { padding-bottom: var(--space-152); } /* 页尾让位 发布条 + tabbar */
.pubbar {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    width: 100%;
    max-width: none;
    padding: var(--sp-3) var(--sp-4);
    background: linear-gradient(transparent, var(--page) 30%);
    z-index: 60;
}
.pub-btn {
    display: block;
    width: 100%;
    height: var(--control-height-touch);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--ink);
    color: var(--paper);
    font-size: var(--text-base);
    font-weight: 800;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.pub-btn:hover { background: #4a3b24; }
.pub-btn:active { transform: translateY(1px); }
.pub-btn:disabled { opacity: .6; cursor: not-allowed; }

@media (max-width: 768px) {
    .pubbar { bottom: calc(66px + env(safe-area-inset-bottom)); }
}

/* ===== 桌面适配（≥769）===== */
@media (min-width: 769px) {
    /* 桌面：发帖列收窄并居中，与底部发布条同宽 */
    .publish-post-page { max-width: 640px; }
    .pubbar { max-width: 640px; }
}

/* ===== 发动态页视觉改版（卡片分区 + 统一留白） ===== */
.publish-post-page { max-width: 640px; }
.topbar { padding: var(--sp-3) 0 var(--sp-2); }
.title { font-size: var(--text-base); font-weight: 800; letter-spacing: .5px; }

.compose-card {
    margin-top: var(--sp-3);
    padding: var(--sp-4);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-16);
    box-shadow: 0 4px 16px rgba(140, 110, 60, .05);
}
.compose-input {
    width: 100%;
    min-height: 148px;
    max-height: 420px;
    overflow-y: auto;
    border: 0;
    background: transparent;
    resize: none;
    field-sizing: content;
    outline: none;
    font-family: inherit;
    font-size: var(--text-base);
    line-height: var(--leading-base);
    color: var(--ink);
}
.compose-input::placeholder { color: #9C8B70; }
.compose-meta { display: flex; justify-content: flex-end; margin-top: var(--sp-1); font-size: var(--text-xs); color: var(--ink-2); }
.compose-card .pics { padding-top: var(--sp-3); }
.p { aspect-ratio: 3 / 4; }

/* 媒体横条：一行横向排列，左右箭头切换，末尾添加按钮 */
.media-bar { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-3); }
.media-bar .pics {
    flex: 1;
    display: flex;
    gap: var(--sp-2);
    overflow-x: auto;
    padding: var(--sp-hair) 0;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
}
.media-bar .pics::-webkit-scrollbar { display: none; }
.media-bar .p { flex: 0 0 86px; width: 86px; aspect-ratio: 3 / 4; scroll-snap-align: start; }
.nav-arrow {
    width: 24px; flex-shrink: 0; height: 70px;
    border: 0; background: transparent; color: var(--ink-3);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; transition: color var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.nav-arrow:hover:not(:disabled) { color: var(--brand-dark); }
.nav-arrow:disabled { opacity: .22; cursor: default; }
.cover-tag {
    position: absolute; left: 4px; top: 4px;
    background: var(--brand); color: var(--paper);
    font-size: var(--text-xs); font-weight: 700;
    padding: var(--sp-hair) var(--sp-2); border-radius: var(--radius-4);
}

/* 店铺引用弹窗 */
.shop-selected { margin-bottom: var(--sp-3); padding: var(--sp-3) var(--sp-3); background: var(--page); border-radius: var(--radius-8); }
.shop-selected-head { margin-bottom: var(--sp-2); font-size: var(--text-xs); color: var(--ink-2); }
.shop-selected .link-chips { margin-top: 0; }
.shop-search {
    display: flex; align-items: center; gap: var(--sp-2);
    height: 38px; padding: 0 var(--sp-3);
    border: 1px solid var(--line); border-radius: var(--radius-8); background: var(--page);
}
.shop-search svg { flex-shrink: 0; color: var(--ink-2); }
.shop-search input {
    flex: 1; min-width: 0; border: 0; background: transparent; outline: none;
    font-family: inherit; font-size: var(--text-xs); color: var(--ink);
}
.shop-list { margin-top: var(--sp-3); max-height: 320px; overflow-y: auto; }
.shop-item {
    display: flex; align-items: center; gap: var(--sp-2);
    width: 100%; padding: var(--sp-3) var(--sp-2);
    border: 0; border-top: 1px solid var(--line);
    background: transparent; text-align: left; cursor: pointer;
}
.shop-item:first-of-type { border-top: 0; }
.shop-item.on { background: var(--brand-light); }
.shop-item .link-main { flex: 1; }
.shop-check {
    flex-shrink: 0; width: 20px; height: 20px; border-radius: var(--radius-circle);
    background: var(--page); color: var(--ink-2);
    font-size: var(--text-xs); line-height: var(--leading-xs); text-align: center;
}
.shop-item.on .shop-check { background: var(--brand); color: var(--paper); }

/* 添加图片来源弹窗 */
.add-opt {
    display: flex; align-items: center; gap: var(--sp-3);
    width: 100%; padding: var(--sp-4) var(--sp-3);
    border: 0; border-radius: var(--radius-12);
    background: var(--page); text-align: left; cursor: pointer;
}
.add-opt + .add-opt { margin-top: var(--sp-2); }
.add-opt:hover { background: var(--brand-light); }
.add-opt-icon {
    width: var(--icon-xl); height: var(--icon-xl); border-radius: var(--radius-12);
    background: var(--paper); color: var(--brand-dark);
    display: flex; align-items: center; justify-content: center;
    font-size: var(--text-lg); flex-shrink: 0;
}
.add-opt-main { display: flex; flex-direction: column; gap: var(--sp-hair); }
.add-opt-main b { font-size: var(--text-sm); font-weight: 700; color: var(--ink); }
.add-opt-main i { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); }

.p.add { flex-direction: column; gap: var(--sp-hair); background: var(--page); }
.p.add .plus { font-size: var(--text-xl); line-height: 1; font-weight: 300; }
.p.add i { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); }
.p.add.journal { border-style: solid; border-color: var(--line); font-family: inherit; }
.p.dragging { opacity: .45; }
.p .order {
    position: absolute; left: 4px; top: 4px;
    min-width: 15px; height: 15px; padding: 0 var(--sp-1);
    border-radius: var(--radius-4); background: rgba(58, 46, 26, .58);
    color: var(--paper); font-size: var(--text-xs); line-height: var(--leading-xs); text-align: center;
}
/* 左右移动排序按钮：触摸设备也能调整顺序 */
.p .move {
    position: absolute; bottom: 5px;
    width: 20px; height: 20px; border-radius: var(--radius-circle);
    background: rgba(58, 46, 26, .55); color: var(--paper);
    font-size: var(--text-sm); line-height: var(--leading-sm); text-align: center;
    cursor: pointer; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out);
}
.p:hover .move { opacity: 1; }
.p .move.left { left: 5px; }
.p .move.right { right: 5px; }
@media (hover: none) {
    .p .move { opacity: .85; }
}
.p :deep(.jm-stage) { border: 0; border-radius: 0; height: 100%; padding-top: 0; }

.panel {
    margin-top: var(--sp-3);
    padding: var(--sp-4) var(--sp-4) var(--sp-4);
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-12);
}
.panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.panel-head b { font-size: var(--text-sm); font-weight: 800; color: var(--ink); }
.panel-head span { font-size: var(--text-xs); color: var(--ink-2); }

.ref-actions { display: flex; gap: var(--sp-2); }
.ref-add {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    height: 38px;
    border: 1px dashed var(--line);
    border-radius: var(--radius-8);
    background: transparent;
    color: var(--ink-2);
    font-size: var(--text-xs);
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.ref-add:hover, .ref-add.on { border-color: var(--brand); color: var(--brand-dark); background: var(--brand-light); }
.quote-chip { margin-top: var(--sp-3); }

/* 店铺选择：快捷分组标题 + 名称/副标题两行 */
.link-group-title { padding: var(--sp-2) var(--sp-2) var(--sp-1); font-size: var(--text-xs); color: var(--ink-2); letter-spacing: .5px; }
.link-main { display: flex; flex-direction: column; gap: var(--sp-hair); min-width: 0; }
.link-main b { font-size: var(--text-xs); font-weight: 700; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.link-main i { font-style: normal; font-size: var(--text-xs); color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.vis-seg { display: flex; gap: var(--sp-1); padding: var(--sp-1); background: var(--page); border-radius: var(--radius-8); }
.vis-seg button {
    flex: 1;
    height: var(--control-height-sm);
    border: 0;
    border-radius: var(--radius-6);
    background: transparent;
    color: var(--ink-2);
    font-size: var(--text-xs);
    font-weight: 600;
    cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.vis-seg button.on { background: var(--paper); color: var(--ink); box-shadow: 0 1px 3px rgba(58, 46, 26, .12); }

.pubbar { max-width: 640px; }
.pub-btn { background: var(--brand); border-radius: var(--radius-12); }
.pub-btn:hover { background: var(--brand-dark); }
</style>
