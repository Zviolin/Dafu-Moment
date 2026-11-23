/**
 * 社区流服务（大修复后口径）
 * 社区 = 动态（post）流：点评只出现在商家/档口/菜品的评价区，不再混入社区。
 * 筛选：sort 热门/最新/关注 + mine 只看本人。
 * 排序：热门统一用「点赞×3 + 评论×2 + 7 天新鲜度」；最新严格按创建时间倒序；
 *      关注先按真实 follow_relation 圈定作者，再按时间倒序。
 * 动态可引用：店铺（食堂/档口/菜品）、自己的点评、自己的商家打卡。
 */
const { query, query_one } = require('../db/pool');
const { has_table, has_column } = require('../utils/schema');
const followSvc = require('./follow.service');

/** 允许的排序 */
const SORTS = ['hot', 'latest', 'following'];
/** 热门分的新鲜度窗口（7 天线性衰减） */
const FRESH_WINDOW_MS = 7 * 86400000;
/** 单次聚合候选上限，避免深分页时把整表拉进内存 */
const CANDIDATE_MAX = 300;

/**
 * 防御解析 JSON 数组列（mysql2 可能返字符串或已解析数组）
 * @param {*} v
 * @returns {Array}
 */
function parse_arr(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
        try {
            const a = JSON.parse(v);
            return Array.isArray(a) ? a : [];
        } catch {
            return [];
        }
    }
    return [];
}

/**
 * 图片对象键归一：站内路径与完整链接原样保留，其余按 MinIO 键补 /img/
 * @param {string} k
 * @returns {string}
 */
function image_url(k) {
    const s = String(k || '');
    return /^(https?:|blob:|\/)/.test(s) ? s : `/img/${s}`;
}

/**
 * 引用 ID 数字归一：兼容新口径纯数字与历史 p1/s1/d1 前缀
 * @param {*} raw
 * @returns {number}
 */
function ref_id(raw) {
    const n = Number(String(raw || '').replace(/^[a-zA-Z]+/, ''));
    return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * 有序媒体列表：media 优先；旧数据回退 images；
 * 历史动态把「手账引用」并入媒体末尾，保证手账始终按图片展示。
 * @param {Object} p
 * @returns {Array}
 */
function media_of(p) {
    let media = p.media;
    if (typeof media === 'string') {
        try { media = JSON.parse(media); } catch { media = null; }
    }
    const base = Array.isArray(media) && media.length
        ? media
        : parse_arr(p.images).filter(Boolean).map((key) => ({ kind: 'image', key }));
    const legacyJournals = parse_arr(p.links)
        .filter((l) => l.kind === 'journal' && l.journal)
        .map((l) => ({
            kind: 'journal',
            id: Number(l.id) || 0,
            name: String(l.name || '美食手账'),
            journal: l.journal,
        }));
    if (!legacyJournals.length) return base;
    const exists = new Set(base.filter((m) => m.kind === 'journal').map((m) => String(m.id)));
    // 历史手账动态：手账是该动态的主体内容，放到媒体首位作为封面
    return [...legacyJournals.filter((j) => !exists.has(String(j.id))), ...base];
}

/**
 * 动态引用块：店铺（食堂/档口/菜品）、点评、打卡统一带站内跳转路径
 * 兼容历史 kind「食堂/档口/菜品」与 p/s/d 前缀 id。
 * @param {Array} links
 * @returns {Array<{kind:string,id:number,name:string,url:string}>}
 */
function refs_of(links) {
    return parse_arr(links).map((l) => {
        const rawKind = String(l.kind || '');
        const id = ref_id(l.id);
        let kind = rawKind;
        let url = '';
        if (rawKind === 'checkin') url = `/checkin/${id}`;
        else if (rawKind === 'review') url = `/post/${id}`;
        else if (rawKind === 'journal') url = '';
        else if (rawKind === 'dish' || rawKind === '菜品') { kind = 'dish'; url = `/dish/${id}`; }
        else if (rawKind === 'station' || rawKind === '档口') { kind = 'station'; url = `/station/${id}`; }
        else if (rawKind === 'canteen' || rawKind === '食堂' || rawKind === '点位') { kind = 'canteen'; url = `/canteen/${id}`; }
        const out = { kind, id, name: String(l.name || ''), url };
        // 手账引用：透传发布时保存的渲染快照与展示方式
        if (kind === 'journal') {
            out.style = l.style === 'image' ? 'image' : 'card';
            out.journal = l.journal && typeof l.journal === 'object' ? l.journal : null;
        }
        return out;
    }).filter((r) => r.id > 0 && r.kind !== 'journal');
}

/**
 * 热门分：互动量 + 新鲜度
 * @param {number} likes
 * @param {number} comments
 * @param {string|Date} created_at
 * @returns {number}
 */
function hot_score(likes, comments, created_at) {
    const at = Date.parse(created_at) || 0;
    const age = Math.max(0, Date.now() - at);
    const fresh = Math.max(0, 1 - age / FRESH_WINDOW_MS);
    return (Number(likes) || 0) * 3 + (Number(comments) || 0) * 2 + fresh * 3;
}

/**
 * 顶层评论计数表达式（单层评论口径：回复不重复计数）
 * 评论表可用时实时统计，表未落库时回退 post.comment_count 冗余列
 * @param {string} alias - 帖子表别名
 * @returns {Promise<string>} SQL 表达式（含 AS comment_count 由调用方拼接）
 */
async function comment_count_expr(alias) {
    const table = (await has_table('post_comment')) ? 'post_comment'
        : ((await has_table('review_reply')) ? 'review_reply' : null);
    if (!table) return `${alias}.comment_count`;
    const conds = ['c.parent_type = 1', `c.parent_id = ${alias}.id`];
    if (await has_column(table, 'deleted_at')) conds.push('c.deleted_at IS NULL');
    if (await has_column(table, 'status')) conds.push('c.status = 0');
    return `(SELECT COUNT(*) FROM \`${table}\` c WHERE ${conds.join(' AND ')})`;
}

/**
 * 批量取当前用户已点赞的动态 id（避免逐卡查询）
 * @param {number[]} ids
 * @param {number|null} viewer_id
 * @returns {Promise<Set<number>>}
 */
async function liked_set(ids, viewer_id) {
    if (!viewer_id || !ids.length) return new Set();
    const holes = ids.map(() => '?').join(',');
    const rows = await query(
        `SELECT post_id AS id FROM post_like WHERE user_id = ? AND post_id IN (${holes})`,
        [viewer_id, ...ids]
    );
    return new Set(rows.map((r) => Number(r.id)));
}

/**
 * 动态卡片（引用块来自 post.links）
 * @param {Object} p
 * @param {Set<number>} liked
 * @returns {Object}
 */
function post_card(p, liked) {
    const likes = Number(p.like_count) || 0;
    const comments = Number(p.comment_count) || 0;
    return {
        id: `p-${p.id}`,
        kind: 'post',
        biz_id: Number(p.id),
        author: {
            id: Number(p.user_id),
            nickname: p.nickname,
            avatar_object_key: p.avatar_object_key || null,
        },
        created_at: p.created_at,
        content: p.content || '',
        images: parse_arr(p.images).filter(Boolean).slice(0, 9).map(image_url),
        // 媒体顺序决定封面：第一张即动态封面；手账也是图片的一种
        media: media_of(p),
        topics: parse_arr(p.topics).map(String),
        refs: refs_of(p.links),
        like_count: likes,
        comment_count: comments,
        liked: liked.has(Number(p.id)),
        hot: hot_score(likes, comments, p.created_at),
    };
}

/**
 * 社区动态流
 * @param {Object} opt
 * @param {number|null} opt.viewer_id 当前登录用户
 * @param {'hot'|'latest'|'following'} opt.sort 排序/关注流
 * @param {boolean} opt.mine 只看本人
 * @param {number} opt.page
 * @param {number} opt.size
 * @returns {Promise<{list:Array,total:number,page:number,size:number}>}
 */
async function feed(opt) {
    const sort = SORTS.includes(opt.sort) ? opt.sort : 'latest';
    const page = Math.max(1, Number(opt.page) || 1);
    const size = Math.min(30, Math.max(1, Number(opt.size) || 12));
    const offset = (page - 1) * size;
    const need = Math.min(CANDIDATE_MAX, page * size);

    // 关注流：先圈定作者；未登录或无关注时为空态（不回落成全站）
    let author_ids = null;
    if (sort === 'following') {
        if (!opt.viewer_id) return { list: [], total: 0, page, size };
        author_ids = await followSvc.followee_ids(opt.viewer_id);
        if (!author_ids.length) return { list: [], total: 0, page, size };
    }
    // 只看本人优先于关注过滤
    const mine_id = opt.mine ? opt.viewer_id : null;
    if (opt.mine && !opt.viewer_id) return { list: [], total: 0, page, size };

    const where = ['p.status = 0', 'p.deleted_at IS NULL'];
    const params = [];
    if (mine_id) {
        where.push('p.user_id = ?');
        params.push(mine_id);
    } else if (author_ids) {
        where.push(`p.user_id IN (${author_ids.map(() => '?').join(',')})`);
        params.push(...author_ids);
    }
    // 可见范围：公开所有人可见；仅关注=作者粉丝可见；仅自己=仅作者
    if (opt.viewer_id) {
        where.push(`(p.visibility = 1 OR p.user_id = ? OR (p.visibility = 2 AND EXISTS(
            SELECT 1 FROM follow_relation fr
             WHERE fr.follower_id = ? AND fr.followee_id = p.user_id AND fr.deleted_at IS NULL)))`);
        params.push(opt.viewer_id, opt.viewer_id);
    } else {
        where.push('p.visibility = 1');
    }

    const total_row = await query_one(
        `SELECT COUNT(*) n FROM post p WHERE ${where.join(' AND ')}`,
        params
    );
    // 卡片评论数只计顶层评论（回复不再叠加），与评论区单层口径保持一致
    const cc = await comment_count_expr('p');
    const rows = await query(
        `SELECT p.id, p.user_id, p.content, p.images, p.media, p.topics, p.links,
                p.like_count, ${cc} AS comment_count, p.created_at,
                u.nickname, u.avatar, u.avatar_object_key
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ?`,
        [...params, need]
    );
    const liked = await liked_set(rows.map((p) => Number(p.id)), opt.viewer_id);
    let list = rows.map((p) => post_card(p, liked));
    if (sort === 'hot') {
        list.sort((a, b) => (b.hot - a.hot) || (Date.parse(b.created_at) - Date.parse(a.created_at)));
    }
    list = list.slice(offset, offset + size).map(({ hot, ...card }) => card);
    return { list, total: Number(total_row ? total_row.n : 0), page, size };
}

module.exports = { feed, refs_of, SORTS };
