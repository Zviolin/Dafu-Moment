/**
 * 页面缓存版本（keep-alive 配套）：
 * 页面被缓存后返回能保留标签/筛选/滚动位置；但新增、编辑、删除等写操作后，
 * 需要让对应列表丢弃旧缓存，下次进入时重新加载。这里按路由路径记版本号，
 * App.vue 的缓存 key 会带上该版本，版本一变就会重新挂载页面。
 */
import { reactive } from 'vue';

const versions = reactive({});

/**
 * 让指定路径的缓存失效（下次进入该页面重新加载）
 * @param {string} path 路由路径，如 /footprint、/circle、/collection
 */
export function invalidate_page(path) {
    // 当前页自己发起的写操作（如收藏页里取消收藏）已在本地更新，不必让自己重建
    if (location.pathname === path) return;
    versions[path] = (versions[path] || 0) + 1;
}

/**
 * 读取路径当前的缓存版本
 * @param {string} path
 * @returns {number}
 */
export function page_version(path) {
    return versions[path] || 0;
}

/**
 * 滚动位置记忆（key = route.fullPath）
 *
 * 为什么不用 vue-router 的 savedPosition：它按 history entry 记录，
 * 与 out-in 过渡、keep-alive 恢复、异步列表高度一起用时，记下的往往是过渡中的中间值
 * （实测返回后从 600 被还原成 146）。这里在每次离开页面前主动记录 window.scrollY，
 * 返回时按目标 fullPath 精确还原。
 */
const scroll_positions = new Map();

/**
 * 记录某路由离开时的滚动位置（含 0：返回时也要精确回到顶部，不沿用路由库的旧值）
 * @param {string} full_path
 * @param {number} top
 */
export function save_scroll(full_path, top) {
    if (!full_path) return;
    scroll_positions.set(full_path, Math.max(0, Math.round(top) || 0));
}

/**
 * 读取某路由上次离开时的滚动位置
 * @param {string} full_path
 * @returns {number|null}
 */
export function get_scroll(full_path) {
    const v = scroll_positions.get(full_path);
    return v === undefined ? null : v;
}

/**
 * 页面内部滚动容器记忆（地图「附近推荐」抽屉、足迹手账列表等局部滚动区）
 *
 * window 滚动由 scroll_positions 管；页面里还有大量 overflow-y:auto 的小容器，
 * 它们被 keep-alive 隐藏时滚动位置会被浏览器重置，这里按 (路由, 容器元素) 记录，
 * 回到该页时逐个写回。Map 的 key 直接用元素引用——keep-alive 复用同一批 DOM，引用稳定。
 */
const inner_scroll_positions = new Map();

/**
 * 记录某个内部滚动容器的位置
 * @param {string} full_path
 * @param {Element} el
 * @param {number} top
 */
export function save_inner_scroll(full_path, el, top) {
    if (!full_path || !el) return;
    let m = inner_scroll_positions.get(full_path);
    if (!m) inner_scroll_positions.set(full_path, (m = new Map()));
    m.set(el, Math.max(0, Math.round(top) || 0));
}

/**
 * 取某路由下记录的内部滚动容器
 * @param {string} full_path
 * @returns {Map<Element, number>|null}
 */
export function get_inner_scroll(full_path) {
    return inner_scroll_positions.get(full_path) || null;
}

/** 曾经发生过滚动的内部容器（导航离开前做同步快照用） */
const tracked_inner = new Set();

/**
 * 登记一个内部滚动容器
 * @param {Element} el
 */
export function track_inner(el) {
    if (el) tracked_inner.add(el);
}

/**
 * 导航离开前同步快照当前可见的内部滚动容器。
 * 除了 scroll 事件登记过的容器，再扫一遍 DOM：
 * 直接赋值 scrollTop 后立刻点击跳转时，异步派发的 scroll 事件会晚于 beforeEach 到达、
 * 被导航锁丢弃，只靠事件会漏记，所以这里以真实 scrollTop 为准兜底。
 * @param {string} full_path 当前页路由
 */
export function snapshot_inner_scroll(full_path) {
    tracked_inner.forEach((el) => {
        if (!el.isConnected) { tracked_inner.delete(el); return; }
        if (!el.getBoundingClientRect().height) return; // 不可见（非当前页）的容器跳过
        save_inner_scroll(full_path, el, el.scrollTop);
    });
    // 兜底扫描：只挑真正滚动了且纵向可滚的容器，开销集中在一次布局读取上
    document.querySelectorAll('*').forEach((el) => {
        if (el.scrollTop <= 0) return;
        if (el === document.scrollingElement) return;
        const overflow = getComputedStyle(el).overflowY;
        if (overflow !== 'auto' && overflow !== 'scroll' && overflow !== 'overlay') return;
        if (!el.getBoundingClientRect().height) return;
        track_inner(el);
        save_inner_scroll(full_path, el, el.scrollTop);
    });
}
