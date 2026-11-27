<template>
  <div ref="page_ref" class="page-wrap circle-page">
    <!-- 社区 = 动态流：点评只出现在商家/档口/菜品的评价区 -->
    <div class="sort-row">
      <nav class="sort-tabs" aria-label="社区动态排序">
        <button
          v-for="s in SORTS" :key="s.key" :class="{ on: active_sort === s.key }"
          :disabled="loading" :aria-pressed="active_sort === s.key" @click="switch_sort(s.key)"
        >{{ s.name }}</button>
      </nav>
      <button class="write-review" @click="go_publish">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        发动态
      </button>
    </div>

    <div v-if="load_error" class="feed-warning" role="status">内容暂未加载成功 <button @click="load_feed(true)">重新加载</button></div>
    <div v-if="loading && !posts.length" class="loading-grid" aria-label="正在加载动态"><div v-for="n in 6" :key="n" class="skeleton"></div></div>
    <section v-else-if="feed_list.length" class="feed" aria-label="社区动态流">
      <div v-for="(column, ci) in masonry_columns" :key="ci" class="feed-column"><article v-for="p in column" :key="p.id" class="post-card" @click="go_detail(p)">
        <media-swiper v-if="p.media && p.media.length" :media="p.media" :show-nav="false" @open="go_detail(p)" />
        <button v-else class="text-cover" :aria-label="'查看：'+title_of(p)" @click.stop="go_detail(p)"><p>{{p.content.slice(0,90)}}</p></button>
        <div class="card-copy">
          <button v-if="p.media && p.media.length" class="card-title" @click.stop="go_detail(p)">{{title_of(p)}}</button>
          <!-- 引用块：地点合集卡（图片 + 名称），一行内左右横滑 -->
          <div v-if="p.refs.length" class="refs">
            <div class="refs-head">
              <span class="refs-title">地点合集</span>
              <span class="refs-count">共 {{ p.refs.length }} 个地点</span>
            </div>
            <div class="refs-body" :class="{ multi: p.refs.length > 1 }">
              <div
                class="refs-track"
                @pointerdown="refs_down" @pointermove="refs_move" @pointerup="refs_up" @pointercancel="refs_up"
                @click.capture="refs_click"
              >
                <button v-for="(r, ri) in p.refs" :key="`${r.kind}-${r.id}`" class="ref-item" @click.stop="go_ref(r)">
                  <span class="ref-thumb">
                    <img v-if="ref_img(p, ri)" :src="ref_img(p, ri)" alt="" loading="lazy" />
                    <img v-else :src="ref_icon(r.kind)" alt="" loading="lazy" />
                  </span>
                  <span class="ref-meta">
                    <b class="ref-name">{{ r.name || ref_fallback(r) }}</b>
                    <span class="ref-kind">{{ ref_label(r.kind) }}</span>
                  </span>
                </button>
              </div>
              <!-- 多个地点时给出右侧翻页按钮，引导横向滑动 -->
              <button
                v-if="p.refs.length > 1" class="refs-next"
                aria-label="查看下一个地点" @click.stop="scroll_refs"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7" /></svg>
              </button>
            </div>
          </div>
          <div v-if="p.topics.length" class="topics"><span v-for="t in p.topics.slice(0,2)" :key="t">{{t}}</span></div>
          <div class="card-bottom"><span class="who"><img :src="avatar_of(p)" alt="" @error="$event.target.src='/assets/avatar-user.png'"><span>{{p.author.nickname}}</span></span><button class="like" :class="{on:p.liked}" :disabled="liking[p.id]" :aria-label="(p.liked?'取消点赞：':'点赞：')+title_of(p)" :aria-pressed="p.liked" @click.stop="toggle_like(p)"><svg width="16" height="16" viewBox="0 0 24 24" :fill="p.liked?'currentColor':'none'" stroke="currentColor" stroke-width="1.7"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><span>{{p.like_count || '赞'}}</span></button></div>
        </div>
      </article></div>
    </section>
    <div v-else class="empty-feed">
      <template v-if="active_sort === 'following'">
        <span>关注的同学还没有发布动态</span>
        <button @click="$router.push('/follows')">去关注同学</button>
      </template>
      <template v-else><span>还没有新的动态</span><button @click="go_publish">去发布</button></template>
    </div>
    <div v-if="feed_list.length" class="feed-end">
      <span v-if="loading">加载中…</span>
      <span v-else-if="!has_more">没有更多了</span>
      <span v-else class="auto-hint">下滑自动加载</span>
    </div>
  </div>
</template>
<script setup>

/**
 * 社区（/circle）：只展示动态（post）流。
 * - 点评不再混入社区，统一回到商家/档口/菜品的评价区
 * - 筛选：热门 / 最新 / 关注（关注读取真实 follow_relation）
 * - 动态可引用店铺（食堂/档口/菜品）、自己的点评、自己的商家打卡
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api_community, api_post } from '../api';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '../stores/auth';
import { avatar_url, img_url } from '../utils/format';
import MediaSwiper from '../components/media-swiper.vue';

const router = useRouter();
const auth = useAuthStore();

/** 排序：热门 / 最新 / 关注 */
const SORTS = [
    { key: 'hot', name: '热门' },
    { key: 'latest', name: '最新' },
    { key: 'following', name: '关注' },
];

const active_sort = ref('latest');
const loading = ref(false);
const posts = ref([]);
const total = ref(0);
const page = ref(1);
const load_error = ref(false);
const image_errors = ref({});
const liking = ref({});
const PAGE_SIZE = 12;

/* ---------- 自适应列数（小红书式瀑布流：最少 2 列、最多 6 列、居中铺满不超宽） ---------- */
const page_ref = ref(null);
const col_count = ref(2);
let col_ro = null;

/**
 * 由内容宽度推算列数：单卡不小于 208px，最多 6 列、最少 2 列
 * @param {number} w 内容宽度（不含页面左右 padding）
 * @returns {number}
 */
function cols_for_width(w) {
    const gap = w <= 768 ? 9 : 14;
    const min_card = 208;
    if (!w || w < 200) return 2;
    return Math.min(6, Math.max(2, Math.floor((w + gap) / (min_card + gap))));
}

/**
 * 卡片高度权重（相对值，仅用于「填最矮一列」，不参与真实布局）
 * @param {Object} p
 * @returns {number}
 */
function card_weight(p) {
    const has_media = p.media && p.media.length;
    return has_media ? 4.2 : 2.6;
}

/** 是否还有下一页（服务端返回 total） */
const has_more = computed(() => posts.value.length < total.value);

/**
 * 卡片标题：正文第一行，缺省兜底
 * @param {Object} p
 * @returns {string}
 */
function title_of(p) {
    const line = String(p.content || '').split(/\n/).find((s) => s.trim());
    return line ? line.slice(0, 48) : '美食动态';
}

/**
 * 作者头像：自定义对象键走 /img 代理，缺省用站内默认头像
 * @param {Object} p
 * @returns {string}
 */
function avatar_of(p) {
    return avatar_url(p.author && p.author.avatar_object_key) || '/assets/avatar-user.png';
}

/**
 * 引用类型文案
 * @param {string} kind
 * @returns {string}
 */
function ref_label(kind) {
    if (kind === 'checkin') return '打卡';
    if (kind === 'review') return '点评';
    if (kind === 'canteen') return '食堂';
    if (kind === 'station') return '档口';
    if (kind === 'dish') return '菜品';
    if (kind === 'journal') return '手账';
    return kind || '关联';
}

/**
 * 引用名称兜底（名称由服务端回填，正常不会为空）
 * @param {Object} r
 * @returns {string}
 */
function ref_fallback(r) {
    return ref_label(r.kind) + ' #' + r.id;
}

/**
 * 引用卡缩略图：优先取动态实拍图（按引用顺序轮流），没有图时走类型插画兜底
 * @param {Object} p - 动态
 * @param {number} i - 引用下标
 * @returns {string} 图片地址
 */
function ref_img(p, i) {
    const media = Array.isArray(p.media) ? p.media : [];
    const m = media[i % (media.length || 1)];
    return m && m.kind !== 'journal' && m.key ? img_url(m.key) : '';
}

/**
 * 引用类型兜底插画（保证每条引用都有图）
 * @param {string} kind
 * @returns {string}
 */
function ref_icon(kind) {
    if (kind === 'dish') return '/assets/icons/icon-eaten.png';
    if (kind === 'station') return '/assets/icons/scene-stall.png';
    if (kind === 'canteen') return '/assets/icons/scene-canteen.png';
    if (kind === 'checkin') return '/assets/icons/ill-checkin.png';
    if (kind === 'review') return '/assets/icons/tab-circle.png';
    return '/assets/icons/09_功能插画_饭MBTI_餐具菜单.png';
}

/** 瀑布流分列：当前最矮一列优先，避免固定轮询把某列拉得过长 */
const masonry_columns = computed(() => {
    const n = col_count.value;
    const cols = Array.from({ length: n }, () => []);
    const heights = new Array(n).fill(0);
    feed_list.value.forEach((p) => {
        let k = 0;
        for (let i = 1; i < n; i++) { if (heights[i] < heights[k]) k = i; }
        cols[k].push(p);
        heights[k] += card_weight(p);
    });
    return cols;
});

/** 服务端已按排序返回，前端不再二次筛选 */
const feed_list = computed(() => posts.value);

/**
 * 拉取社区动态（reset=true 重载第一页，false 追加）
 * @param {boolean} reset
 */
async function load_feed(reset = true) {
    if (loading.value) return;
    loading.value = true;
    load_error.value = false;
    if (reset) { page.value = 1; posts.value = []; }
    try {
        const d = await api_community.feed({
            sort: active_sort.value,
            page: page.value,
            size: PAGE_SIZE,
        });
        const rows = Array.isArray(d.list) ? d.list : [];
        posts.value = reset ? rows : [...posts.value, ...rows];
        total.value = Number(d.total) || 0;
        if (rows.length) page.value += 1;
    } catch {
        load_error.value = true;
        if (reset) { posts.value = []; total.value = 0; }
    } finally {
        loading.value = false;
    }
}

/**
 * 切换排序（热门 / 最新 / 关注）
 * @param {string} key
 */
function switch_sort(key) {
    if (active_sort.value === key) return;
    active_sort.value = key;
    load_feed(true);
}

/**
 * 滚动到底部附近自动加载下一页（无限滚动）
 */
function maybe_load_more() {
    if (loading.value || !has_more.value) return;
    const el = document.documentElement;
    if (el.scrollTop + window.innerHeight >= el.scrollHeight - 400) load_feed(false);
}

/**
 * 跳动态详情
 * @param {Object} p
 */
function go_detail(p) {
    router.push(`/post/p-${p.biz_id}`);
}

/**
 * 跳引用对象：店铺 / 点评 / 打卡
 * @param {Object} r
 */
function go_ref(r) {
    if (!r.url) return;
    router.push(r.url);
}

/* ===== 地点合集桌面拖拽横滑（移动端保留原生触摸滑动） ===== */
let refs_start_x = 0;
let refs_start_left = 0;
let refs_moved = false;

function refs_down(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = e.currentTarget;
    refs_start_x = e.clientX;
    refs_start_left = el.scrollLeft;
    refs_moved = false;
    el.classList.add('dragging');
    el.setPointerCapture?.(e.pointerId);
}

function refs_move(e) {
    const el = e.currentTarget;
    if (!el.classList.contains('dragging')) return;
    const dx = e.clientX - refs_start_x;
    if (Math.abs(dx) > 4) refs_moved = true;
    el.scrollLeft = refs_start_left - dx;
}

function refs_up(e) {
    e.currentTarget.classList.remove('dragging');
}

function refs_click(e) {
    if (!refs_moved) return;
    e.stopPropagation();
    e.preventDefault();
    refs_moved = false;
}

/** 地点合集「下一个」：翻到末尾后再点回到开头，始终有反馈 */
function scroll_refs(e) {
    const track = e.currentTarget.parentElement.querySelector('.refs-track');
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    if (track.scrollLeft >= max - 2) track.scrollTo({ left: 0, behavior: 'smooth' });
    else track.scrollBy({ left: track.clientWidth, behavior: 'smooth' });
}

/**
 * 去发动态（未登录先登录并保留回跳）
 */
function go_publish() {
    if (!auth.is_login) { router.push({ path: '/login', query: { redirect: '/circle' } }); return; }
    router.push('/post-publish');
}

/**
 * 点赞切换（社区只有动态，统一走 api_post.like）
 * @param {Object} p
 */
async function toggle_like(p) {
    if (!auth.is_login) { router.push({ path: '/login', query: { redirect: '/circle' } }); return; }
    if (liking.value[p.id]) return;
    liking.value[p.id] = true;
    try {
        const d = await api_post.like(p.biz_id);
        p.liked = !!d.liked;
        p.like_count = Number(d.likeCount ?? d.like_count) || 0;
    } catch { ElMessage.warning('点赞未成功，请重试'); }
    finally { liking.value[p.id] = false; }
}

onMounted(async () => {
    await load_feed(true);
    col_count.value = cols_for_width((window.innerWidth || 1280) - 32);
    if (page_ref.value && typeof ResizeObserver !== 'undefined') {
        col_ro = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect?.width || 0;
            if (w <= 0) return;
            const next = cols_for_width(w);
            if (next !== col_count.value) col_count.value = next;
        });
        col_ro.observe(page_ref.value);
    }
    window.addEventListener('scroll', maybe_load_more, { passive: true });
    // 首屏不足一屏时自动补一页
    maybe_load_more();
});

onBeforeUnmount(() => {
    if (col_ro) { col_ro.disconnect(); col_ro = null; }
    window.removeEventListener('scroll', maybe_load_more);
});

</script>
<style scoped>
/* 桌面横向铺满但不过宽：容器上限 1440，居中；列数由 JS 按内容宽度算（2–6 列） */
.circle-page { --accent:var(--brand); max-width:1440px; min-height:100dvh; margin:auto; padding:0 var(--sp-4) var(--space-88); background:var(--page); color:var(--ink); font-family:var(--font-round); }
/* 顶部一行：排序筛选居中，「发动态」固定在右侧，二者同一行 */
.sort-row { position:relative; display:flex; align-items:center; justify-content:center; padding:var(--sp-3) 0 var(--sp-3); }
.sort-tabs { display:flex; gap:var(--sp-2); justify-content:center; }
.sort-tabs button { padding:var(--sp-2) var(--sp-4); border:1px solid var(--line); border-radius:var(--radius-pill); background:var(--paper); color:var(--ink-2); font-size:var(--text-xs); font-weight:600; cursor:pointer; transition:background var(--dur-fast) var(--ease-out),color var(--dur-fast) var(--ease-out),border-color var(--dur-fast) var(--ease-out); }
.sort-tabs button.on { background:var(--brand); border-color:var(--brand); color:var(--paper); }
.sort-tabs button:disabled { opacity:.6; cursor:default; }
/* 「发动态」主按钮（与排序同一行右侧） */
.write-review {
    position:absolute; right:0; top:50%; transform:translateY(-50%);
    display:inline-flex; align-items:center; gap:var(--sp-2); height:var(--control-height-sm); padding:0 var(--sp-4); flex-shrink:0;
    border:0; border-radius:var(--radius-sm); background:var(--brand); color:var(--paper);
    font-size:var(--text-sm); font-weight:700; cursor:pointer; white-space:nowrap;
    box-shadow:0 6px 16px rgba(201,138,30,.26);
    transition:transform var(--dur-base) var(--ease-soft), box-shadow var(--dur-base) var(--ease-soft);
}
.write-review:hover { transform:translateY(calc(-50% - 2px)); box-shadow:0 10px 22px rgba(201,138,30,.34); }
button { font-family:inherit; }
/* 瀑布流：flex 等宽列（列数 = masonry_columns.length），居中铺满，列高由内容决定 */
.feed { display:flex; gap:var(--sp-4); align-items:flex-start; justify-content:center; }
.feed-column { flex:1 1 0; min-width:0; }
.post-card { width:100%; margin:0 0 var(--sp-4); background:var(--paper); border-radius:var(--radius-12); overflow:hidden; cursor:pointer; transition:transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out); }
.post-card:hover { transform:translateY(-1px); box-shadow:0 8px 22px rgba(140,110,60,.1); }
.cover { display:block; position:relative; width:100%; border:0; padding:0; background:var(--line); cursor:pointer; }
.cover img { display:block; width:100%; height:auto; max-height:360px; object-fit:cover; }
.image-count { position:absolute; top:8px; right:8px; background:#0006; border-radius:var(--radius-4); color:var(--paper); padding:var(--sp-hair) var(--sp-2); font-size:var(--text-xs); }
.text-cover { width:100%; background:var(--brand-light); border:0; padding:var(--sp-5) var(--sp-4); text-align:left; color:var(--ink); cursor:pointer; }
.text-cover>span { color:var(--ink-2); font-size:var(--text-xs); }
.text-cover p { margin:0; font-size:var(--text-lg); font-weight:600; line-height:var(--leading-lg); display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.card-copy { padding:var(--sp-3) var(--sp-3) var(--sp-3); }
.card-title { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; padding:0; border:0; background:none; color:var(--ink); text-align:left; font-size:var(--text-sm); font-weight:600; line-height:var(--leading-sm); overflow-wrap:anywhere; cursor:pointer; }
/* 引用块：动态引用的店铺 / 点评 / 打卡 */
.refs { margin-top:var(--sp-2); }
.refs-head { display:flex; align-items:baseline; gap:var(--sp-2); margin-bottom:var(--sp-1); }
.refs-title { font-size:var(--text-xs); font-weight:800; color:var(--ink); }
.refs-count { font-size:var(--text-xs); color:var(--ink-3); }
.refs-body { position:relative; }
/* 一行内左右横滑：单卡与卡片同宽，多地点时滑动切换 */
.refs-track { display:flex; gap:var(--sp-2); overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; -webkit-overflow-scrolling:touch; cursor:grab; user-select:none; }
.refs-track::-webkit-scrollbar { display:none; }
.refs-track.dragging { cursor:grabbing; }
.ref-item { display:flex; align-items:center; gap:var(--sp-2); flex:0 0 100%; width:100%; padding:var(--sp-2) var(--sp-2); border:1px solid var(--line); border-radius:var(--radius-12); background:var(--page); text-align:left; cursor:pointer; box-sizing:border-box; }
.ref-item:hover { background:var(--brand-light); border-color:var(--brand); }
/* 多地点：右侧留出翻页按钮的位置，避免压住文字 */
.refs-body.multi .ref-item { padding-right:var(--sp-6); }
.refs-next {
  position:absolute; right:4px; top:50%; transform:translateY(-50%);
  width:24px; height:24px; padding:0;
  display:flex; align-items:center; justify-content:center;
  border-radius:var(--radius-circle);
  background:var(--paper); border:1px solid var(--line);
  color:var(--brand-dark);
  box-shadow:0 2px 6px rgba(140,110,60,.16);
  cursor:pointer; z-index:1;
}
.refs-next:hover { background:var(--brand-light); border-color:var(--brand); }
.ref-thumb { width:46px; height:46px; flex-shrink:0; border-radius:var(--radius-8); overflow:hidden; background:var(--paper); display:flex; align-items:center; justify-content:center; }
.ref-thumb img { width:100%; height:100%; object-fit:cover; pointer-events:none; -webkit-user-drag:none; }
.ref-meta { flex:1; min-width:0; display:flex; flex-direction:column; gap:var(--sp-hair); }
.ref-kind { font-size:var(--text-xs); font-weight:700; color:var(--brand-dark); }
.ref-name { font-size:var(--text-xs); color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.topics { display:flex; gap:var(--sp-2); white-space:nowrap; overflow:hidden; margin-top:var(--sp-2); color:var(--ink-3); font-size:var(--text-xs); }
.card-bottom { display:flex; align-items:center; justify-content:space-between; gap:var(--sp-2); margin-top:var(--sp-3); }
.who { display:flex; align-items:center; gap:var(--sp-2); min-width:0; font-size:var(--text-xs); color:var(--ink-2); }
.who img { width:19px; height:19px; object-fit:cover; border-radius:var(--radius-circle); flex-shrink:0; }
.who>span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.like { display:flex; align-items:center; gap:var(--sp-1); flex-shrink:0; border:0; padding:var(--sp-2) 0 var(--sp-2) var(--sp-1); background:none; color:var(--ink-2); font-size:var(--text-xs); cursor:pointer; }
.like.on { color:var(--brand); }.like:disabled { opacity:.5; }
.load-more { padding:var(--sp-3) var(--sp-5); color:var(--ink-2); background:var(--paper); border:1px solid var(--line); border-radius:var(--radius-16); cursor:pointer; }.load-more:disabled {opacity:.5;}
.feed-end { padding:var(--sp-5) 0; text-align:center; color:var(--ink-2); font-size:var(--text-xs); }
.feed-warning { font-size:var(--text-xs); padding:var(--sp-3); color:#777; }.feed-warning button { color:var(--accent); border:0; background:none; cursor:pointer; }
.loading-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:var(--sp-4); }.skeleton { height:230px; border-radius:var(--radius-12); background:var(--line); }
.empty-feed { padding:var(--space-80) var(--sp-4); text-align:center; color:var(--ink-2); font-size:var(--text-sm); }.empty-feed button { display:block; margin:var(--sp-5) auto; border:0; border-radius:var(--radius-24); padding:var(--sp-3) var(--sp-5); background:var(--accent); color:var(--paper); cursor:pointer; }
:global(.app-shell:has(.circle-page) > .footer) { display:none; }
/* 移动端 */
@media(max-width:768px) {
    .circle-page { max-width:680px; padding:0 var(--sp-3) var(--space-88); }
    .write-review { height:var(--control-height-sm); padding:0 var(--sp-3); font-size:var(--text-xs); }
    .write-review svg { width:var(--icon-sm); height:var(--icon-sm); }
    .sort-row { padding-bottom:var(--sp-3); }
    .feed { gap:var(--sp-3); }
    .post-card { margin-bottom:var(--sp-3); border-radius:var(--radius-8); }
    .loading-grid { gap:var(--sp-3); }
    .skeleton { border-radius:var(--radius-8); }
}
@media(min-width:769px) {
    .circle-page { padding-top:var(--sp-3); }
}
/* 超窄屏：压缩排序与发动态，避免右侧按钮压住居中排序 */
@media(max-width:350px) {
    .sort-tabs { gap:var(--sp-2); }
    .sort-tabs button { padding:var(--sp-2) var(--sp-3); }
    .write-review { font-size:var(--text-xs); padding:0 var(--sp-3); gap:var(--sp-1); }
    .write-review svg { width:var(--icon-sm); height:var(--icon-sm); }
}
</style>
