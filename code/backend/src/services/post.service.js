/**
 * 社区动态服务（r78 测试修正）：
 * - 发布动态真实落 post 表，供点评圈「推荐 / 最新」与「分享一条美食动态」任务使用
 * - 点赞写 post_like 并同步 like_count；评论数实时统计
 * - 仅返回 status=0 且未软删的动态
 */
const { query, query_one } = require('../db/pool');
const { err } = require('../utils/api-error');
const { refs_of } = require('./community.service');
const { has_table } = require('../utils/schema');
const notification = require('./notification.service');

/**
 * 防御解析 JSON 列
 * @param {*} v
 * @param {Array} fallback
 * @returns {Array}
 */
function parse_arr(v, fallback = []) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
        try {
            const a = JSON.parse(v);
            return Array.isArray(a) ? a : fallback;
        } catch {
            return fallback;
        }
    }
    return fallback;
}

/**
 * 有序媒体列表：优先 media 列；旧数据回退为 images 字符串数组
 * @param {Object} r
 * @returns {Array}
 */
function media_of(r) {
    let media = r.media;
    if (typeof media === 'string') {
        try { media = JSON.parse(media); } catch { media = null; }
    }
    const base = Array.isArray(media) && media.length
        ? media
        : parse_arr(r.images).filter(Boolean).map((key) => ({ kind: 'image', key }));
    // 历史动态：把手账引用并入媒体，保证手账也按图片展示（不再作为引用块）
    const legacy = parse_arr(r.links)
        .filter((l) => l.kind === 'journal' && l.journal)
        .map((l) => ({
            kind: 'journal',
            id: Number(l.id) || 0,
            name: String(l.name || '美食手账'),
            journal: l.journal,
        }));
    if (!legacy.length) return base;
    const exists = new Set(base.filter((m) => m.kind === 'journal').map((m) => String(m.id)));
    // 历史手账动态：手账放到媒体首位，确保封面就是手账图
    return [...legacy.filter((j) => !exists.has(String(j.id))), ...base];
}

/**
 * 行转响应对象
 * @param {Object} r
 * @returns {Object}
 */
function to_resp(r) {
    return {
        id: Number(r.id),
        kind: 'post',
        content: r.content,
        images: parse_arr(r.images),
        media: media_of(r),
        topics: parse_arr(r.topics),
        links: parse_arr(r.links),
        // 引用块（checkin / review / 历史点位关联）统一带站内跳转路径
        refs: refs_of(r.links),
        visibility: Number(r.visibility) || 1,
        like_count: Number(r.like_count) || 0,
        comment_count: Number(r.comment_count) || 0,
        liked: Number(r.liked) === 1,
        created_at: r.created_at,
        author: {
            id: Number(r.user_id),
            nickname: r.nickname,
            avatar: Number(r.avatar) || 0,
            avatar_object_key: r.avatar_object_key || null,
        },
    };
}

/**
 * 动态列表（推荐=互动/新鲜度加权；最新=严格时间倒序）
 * @param {Object} opt - {tab, page, size, user_id}
 * @returns {Promise<{list:Array,total:number,page:number,size:number}>}
 */
async function list_posts(opt) {
    const where = ['p.status = 0', 'p.deleted_at IS NULL'];
    const params = [];
    const likedExpr = opt.user_id
        ? 'EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)'
        : '0';
    const likeParams = opt.user_id ? [opt.user_id] : [];
    const totalRow = await query_one(`SELECT COUNT(*) n FROM post p WHERE ${where.join(' AND ')}`, []);
    const order = opt.tab === 'recommend'
        // 推荐：点赞 3 分 + 评论 2 分 + 24h 内新鲜度，避免与「最新」完全同序
        ? `(p.like_count * 3 + p.comment_count * 2
            + GREATEST(0, 24 - TIMESTAMPDIFF(HOUR, p.created_at, NOW())) / 12) DESC,
           p.created_at DESC, p.id DESC`
        : 'p.created_at DESC, p.id DESC';
    const rows = await query(
        `SELECT p.id, p.user_id, p.content, p.images, p.topics, p.like_count, p.comment_count,
                p.created_at, u.nickname, u.avatar, u.avatar_object_key,
                ${likedExpr} AS liked
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${order}
         LIMIT ? OFFSET ?`,
        [...likeParams, ...params, opt.size, (opt.page - 1) * opt.size]
    );
    return {
        list: rows.map(to_resp),
        total: Number(totalRow ? totalRow.n : 0),
        page: opt.page,
        size: opt.size,
    };
}

/**
 * 动态详情
 * @param {number} id
 * @param {number|null} userId
 * @returns {Promise<Object>}
 */
async function get_post(id, userId) {
    const rows = await query(
        `SELECT p.*, u.nickname, u.avatar, u.avatar_object_key,
                ${userId ? 'EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)' : '0'} AS liked
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE p.id = ? AND p.status = 0 AND p.deleted_at IS NULL`,
        userId ? [userId, id] : [id]
    );
    if (!rows.length) throw err.not_found('动态不存在或已下架');
    // 可见范围鉴权：仅关注=作者粉丝可见；仅自己=仅作者；越权统一按 404 不暴露存在性
    const row = rows[0];
    const vis = Number(row.visibility) || 1;
    let allowed = vis === 1;
    if (!allowed && userId) {
        allowed = Number(row.user_id) === Number(userId);
        if (!allowed && vis === 2 && (await has_table('follow_relation'))) {
            const rel = await query_one(
                `SELECT id FROM follow_relation
                 WHERE follower_id = ? AND followee_id = ? AND deleted_at IS NULL LIMIT 1`,
                [userId, row.user_id]
            );
            allowed = !!rel;
        }
    }
    if (!allowed) throw err.not_found('动态不存在或已下架');
    return to_resp(row);
}

/**
 * 话题规范化：统一为 #xxx# 形态、去重、单条 ≤12 字、最多 8 个
 * @param {*} list - 原始话题数组（可为预设或手输的纯文本/#文本#）
 * @returns {string[]}
 */
function normalize_topics(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list) {
        const name = String(raw || '').replace(/[#＃]/g, '').trim().slice(0, 12);
        if (!name) continue;
        const tag = `#${name}#`;
        if (!out.includes(tag)) out.push(tag);
        if (out.length >= 8) break;
    }
    return out;
}

/**
 * 解析并校验动态引用：打卡 / 点评必须是本人名下且可展示的对象，
 * 名称由服务端回填（不信任前端提交的展示名）；其余历史点位关联保持原样。
 * @param {number} userId
 * @param {Array} raw - 前端提交的 links
 * @returns {Promise<Array<{kind:string,id:string,name:string}>>}
 */
async function normalize_links(userId, raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const l of raw.slice(0, 5)) {
        const kind = String(l.kind || '').slice(0, 8);
        const id = String(l.id || '').slice(0, 16);
        // 兼容历史 p1/s1/d1 前缀与纯数字两种引用 ID
        const numId = Number(id.replace(/^[a-zA-Z]+/, ''));
        // 店铺引用：食堂 / 档口 / 菜品，名称由服务端回填，前端只需传 kind + id
        if (kind === 'dish' || kind === '菜品') {
            const row = await query_one('SELECT name FROM dish WHERE id = ? AND status = 0', [numId]);
            if (!row) throw err.not_found('引用的菜品不存在或已下架');
            out.push({ kind: 'dish', id: String(numId), name: String(row.name).slice(0, 64) });
            continue;
        }
        if (kind === 'station' || kind === '档口') {
            const row = await query_one('SELECT name FROM station WHERE id = ? AND status < 2', [numId]);
            if (!row) throw err.not_found('引用的档口不存在或已下架');
            out.push({ kind: 'station', id: String(numId), name: String(row.name).slice(0, 64) });
            continue;
        }
        if (kind === 'canteen' || kind === '食堂' || kind === '点位') {
            const row = await query_one('SELECT name FROM canteen WHERE id = ?', [numId]);
            if (!row) throw err.not_found('引用的食堂不存在');
            out.push({ kind: 'canteen', id: String(numId), name: String(row.name).slice(0, 64) });
            continue;
        }
        // 手账引用：存一份渲染快照（背景 + 排版），动态卡片可按「小卡片/图片」两种方式展示
        if (kind === 'journal') {
            const row = await query_one(
                `SELECT id, title, DATE_FORMAT(date, '%Y-%m-%d') AS day, bg, bg_src, layout, cover
                 FROM journal WHERE id = ? AND user_id = ?`,
                [numId, userId]
            );
            if (!row) throw err.not_found('引用的手账不存在');
            let layout = row.layout;
            if (typeof layout === 'string') {
                try { layout = JSON.parse(layout); } catch { layout = []; }
            }
            out.push({
                kind: 'journal',
                id: String(numId),
                name: String(row.title || '美食手账').slice(0, 64),
                style: l.style === 'image' ? 'image' : 'card',
                journal: {
                    bg: Number(row.bg) || 0,
                    bg_src: row.bg_src || null,
                    cover: row.cover || null,
                    date: row.day,
                    layout: Array.isArray(layout) ? layout.slice(0, 60) : [],
                },
            });
            continue;
        }
        if (kind === 'checkin') {
            if (!(await has_table('check_in'))) throw err.not_found('打卡记录不存在');
            const row = await query_one(
                `SELECT c.id, DATE_FORMAT(c.check_in_date, '%Y-%m-%d') AS day, ca.name AS canteen_name
                 FROM check_in c JOIN canteen ca ON ca.id = c.canteen_id
                 WHERE c.id = ? AND c.user_id = ?`,
                [numId, userId]
            );
            if (!row) throw err.forbidden('只能引用自己的打卡记录');
            out.push({ kind, id, name: `${row.canteen_name} · ${row.day} 打卡`.slice(0, 64) });
            continue;
        }
        if (kind === 'review') {
            const row = await query_one(
                `SELECT r.id,
                        CASE r.subject_type WHEN 0 THEN (SELECT name FROM dish WHERE id = r.subject_id)
                                            WHEN 1 THEN (SELECT name FROM station WHERE id = r.subject_id)
                                            ELSE (SELECT name FROM canteen WHERE id = r.subject_id) END AS subject_name
                 FROM review r WHERE r.id = ? AND r.user_id = ? AND r.status = 0`,
                [numId, userId]
            );
            if (!row) throw err.forbidden('只能引用自己的已发布点评');
            out.push({ kind, id, name: String(row.subject_name || '我的点评').slice(0, 64) });
            continue;
        }
        out.push({ kind, id, name: String(l.name || '').slice(0, 64) });
    }
    return out;
}

/**
 * 发布动态
 * @param {number} userId
 * @param {Object} input - {content, images, topics, links}
 * @returns {Promise<Object>}
 */
/**
 * 归一化有序媒体列表：普通图片 + 手账图，最多 9 项，顺序即用户拖动后的顺序
 * 手账只保存渲染快照，不暴露私有手账原文以外的字段。
 * @param {number} userId
 * @param {Array} raw
 * @returns {Promise<Array>}
 */
async function normalize_media(userId, raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw.slice(0, 9)) {
        const kind = String(item?.kind || 'image');
        if (kind === 'image') {
            const key = String(item.key || '').slice(0, 255);
            if (!key || /^https?:/i.test(key)) continue;
            out.push({ kind: 'image', key });
            continue;
        }
        if (kind === 'journal') {
            const jid = Number(item.id);
            if (!Number.isInteger(jid) || jid <= 0) continue;
            const row = await query_one(
                `SELECT id, title, DATE_FORMAT(date, '%Y-%m-%d') AS day, bg, bg_src, layout, cover
                 FROM journal WHERE id = ? AND user_id = ?`,
                [jid, userId]
            );
            if (!row) continue;
            let layout = row.layout;
            if (typeof layout === 'string') {
                try { layout = JSON.parse(layout); } catch { layout = []; }
            }
            out.push({
                kind: 'journal',
                id: jid,
                name: String(row.title || '美食手账').slice(0, 64),
                journal: {
                    bg: Number(row.bg) || 0,
                    bg_src: row.bg_src || null,
                    cover: row.cover || null,
                    date: row.day,
                    layout: Array.isArray(layout) ? layout.slice(0, 60) : [],
                },
            });
        }
    }
    return out;
}

async function create_post(userId, input) {
    const content = String(input.content || '').trim();
    const legacyImages = Array.isArray(input.images) ? input.images.filter(Boolean).slice(0, 9) : [];
    // 新口径：media 决定图片/手账的展示顺序；旧客户端只传 images 时自动转换为纯图片媒体
    const media = Array.isArray(input.media)
        ? await normalize_media(userId, input.media)
        : legacyImages.map((key) => ({ kind: 'image', key }));
    const images = media.filter((m) => m.kind === 'image').map((m) => m.key);
    // 话题：预设 + 自定义统一规范化（最多 8 个，避免自定义后丢标签）
    const topics = normalize_topics(input.topics);
    const links = await normalize_links(userId, input.links);
    if (!content && !media.length) throw err.invalid('动态内容和图片至少填一项');
    if (content.length > 1000) throw err.invalid('正文最多 1000 字');
    // 可见范围：1 公开 / 2 仅关注 / 3 仅自己（缺省公开）
    const visibility = [1, 2, 3].includes(Number(input.visibility)) ? Number(input.visibility) : 1;
    const r = await query(
        'INSERT INTO post (user_id, content, images, media, topics, links, visibility) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [userId, content, JSON.stringify(images), JSON.stringify(media), JSON.stringify(topics), JSON.stringify(links), visibility]
    );
    return get_post(r.insertId, userId);
}

/**
 * 某用户的公开动态（个人主页「动态」Tab）
 * @param {number} userId - 主页主人
 * @param {number|null} viewerId - 访客（计算 liked）
 * @param {number} page
 * @param {number} size
 * @returns {Promise<{list:Array,total:number,page:number,size:number}>}
 */
async function list_user_posts(userId, viewerId = null, page = 1, size = 10) {
    const offset = (page - 1) * size;
    const isSelf = !!viewerId && Number(viewerId) === Number(userId);
    // 他人访问只返回公开动态；本人可见全部（含仅关注 / 仅自己）
    const visCond = isSelf ? '' : ' AND p.visibility = 1';
    const likedSelect = viewerId
        ? 'EXISTS(SELECT 1 FROM post_like pl WHERE pl.post_id = p.id AND pl.user_id = ?)'
        : '0';
    const params = viewerId ? [viewerId] : [];
    const total = await query_one(
        `SELECT COUNT(*) n FROM post p
         WHERE p.user_id = ? AND p.status = 0 AND p.deleted_at IS NULL${visCond}`,
        [userId]
    );
    const rows = await query(
        `SELECT p.*, ${likedSelect} AS liked, u.nickname, u.avatar, u.avatar_object_key
         FROM post p JOIN user u ON u.id = p.user_id
         WHERE p.user_id = ? AND p.status = 0 AND p.deleted_at IS NULL${visCond}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`,
        [...params, userId, size, offset]
    );
    return {
        list: rows.map(to_resp),
        total: Number(total ? total.n : 0),
        page,
        size,
    };
}

/**
 * 编辑动态（仅作者本人）：正文 / 媒体 / 话题 / 引用 / 可见范围均可修改
 * @param {number} userId
 * @param {number} postId
 * @param {Object} input
 * @returns {Promise<Object>}
 */
async function update_post(userId, postId, input) {
    const row = await query_one(
        'SELECT id, user_id FROM post WHERE id = ? AND deleted_at IS NULL',
        [postId]
    );
    if (!row) throw err.not_found('动态不存在或已删除');
    if (Number(row.user_id) !== Number(userId)) throw err.forbidden('只能修改自己的动态');

    const content = String(input.content || '').trim();
    const legacyImages = Array.isArray(input.images) ? input.images.filter(Boolean).slice(0, 9) : [];
    const media = Array.isArray(input.media)
        ? await normalize_media(userId, input.media)
        : legacyImages.map((key) => ({ kind: 'image', key }));
    const images = media.filter((m) => m.kind === 'image').map((m) => m.key);
    const topics = normalize_topics(input.topics);
    const links = await normalize_links(userId, input.links);
    if (!content && !media.length) throw err.invalid('动态内容和图片至少填一项');
    if (content.length > 1000) throw err.invalid('正文最多 1000 字');
    const visibility = [1, 2, 3].includes(Number(input.visibility)) ? Number(input.visibility) : 1;
    await query(
        `UPDATE post SET content = ?, images = ?, media = ?, topics = ?, links = ?, visibility = ?
         WHERE id = ?`,
        [content, JSON.stringify(images), JSON.stringify(media), JSON.stringify(topics), JSON.stringify(links), visibility, postId]
    );
    return get_post(postId, userId);
}

/**
 * 点赞 / 取消点赞（幂等）
 * @param {number} userId
 * @param {number} postId
 * @returns {Promise<{liked:boolean, like_count:number}>}
 */
async function toggle_like(userId, postId) {
    const post = await query_one('SELECT id, user_id FROM post WHERE id = ? AND status = 0 AND deleted_at IS NULL', [postId]);
    if (!post) throw err.not_found('动态不存在');
    const existing = await query_one(
        'SELECT 1 x FROM post_like WHERE user_id = ? AND post_id = ?',
        [userId, postId]
    );
    let liked;
    if (existing) {
        await query('DELETE FROM post_like WHERE user_id = ? AND post_id = ?', [userId, postId]);
        liked = false;
    } else {
        await query('INSERT INTO post_like (user_id, post_id) VALUES (?, ?)', [userId, postId]);
        liked = true;
        // 点赞通知（T-13）：非自赞才通知作者，展示层按 type + 24h 窗口合并
        if (Number(post.user_id) !== Number(userId)) {
            const liker = await query_one('SELECT nickname FROM `user` WHERE id = ?', [userId]);
            await notification.create(
                post.user_id, 'like', '收到新的点赞',
                `${liker ? liker.nickname : '有同学'} 赞了你的动态`, 'post', postId
            );
        }
    }
    const countRow = await query_one('SELECT COUNT(*) n FROM post_like WHERE post_id = ?', [postId]);
    const likeCount = Number(countRow.n) || 0;
    await query('UPDATE post SET like_count = ? WHERE id = ?', [likeCount, postId]);
    return { liked, like_count: likeCount };
}

/**
 * 删除自己的动态（软删）
 * @param {number} userId
 * @param {number} postId
 * @returns {Promise<{deleted:boolean, id:number}>}
 */
async function delete_post(userId, postId) {
    const row = await query_one('SELECT user_id FROM post WHERE id = ? AND deleted_at IS NULL', [postId]);
    if (!row) throw err.not_found('动态不存在');
    if (Number(row.user_id) !== Number(userId)) throw err.forbidden('只能删除自己的动态');
    await query('UPDATE post SET deleted_at = NOW() WHERE id = ?', [postId]);
    return { deleted: true, id: postId };
}

module.exports = { list_posts, list_user_posts, get_post, create_post, update_post, toggle_like, delete_post };
