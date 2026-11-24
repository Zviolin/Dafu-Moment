/**
 * API 模块：按域拆分的请求函数（snake_case 命名）
 */
import http from './http';
import { invalidate_page } from '../utils/page-cache';

export const api_auth = {
    register: (data) => http.post('/auth/register', data),
    login: (data) => http.post('/auth/login', data),
    me: () => http.get('/auth/me'),
    // 图形验证码：{captchaId, imageBase64}（登录/注册提交时需带 captchaId + captchaCode）
    get_captcha: () => http.get('/auth/captcha'),
    update_profile: (d) => http.put('/me/profile', d),
    update_password: (d) => http.put('/me/password', d),
    // 福大统一身份认证（r50/r51）：绑定 / 解绑 / SSO 登录 / CAS 模式探测
    fzu_bind: (d) => http.post('/auth/fzu/bind', d),
    fzu_unbind: () => http.delete('/auth/fzu/bind'),
    fzu_sso: (d) => http.post('/auth/fzu/sso', d),
    fzu_cas_mode: () => http.get('/auth/fzu/cas/mode'),
    // 统一身份口令本人改密（r80）：旧口令 + 新口令 + 确认新口令（双重输入）
    fzu_update_password: (d) => http.put('/me/fzu/password', d),
};

// 个人主页：用户信息 + 三板块分页（tab=reviews|checkins|posts）
// 返回 {user, stats, title, follow, visibility, counts, tab, hidden, reviews, checkins, posts}
// 关注关系（T-14）：列表与按钮状态统一走后端 follow_relation
export const api_follow = {
    mine: () => http.get('/me/follows'),
    // 任意用户的关注 / 粉丝（游客可看；登录时带 viewer_followed）
    of_user: (id) => http.get(`/users/${id}/follows`),
    status: (id) => http.get(`/users/${id}/follow-status`),
    follow: (id) => http.post(`/users/${id}/follow`),
    unfollow: (id) => http.delete(`/users/${id}/follow`),
};

export const api_user = {
    profile: (id, params) => http.get(`/users/${id}/profile`, { params }),
    // 关注态（登录后取他人主页按钮初始态）：{followed, available}
    follow_status: (id) => http.get(`/users/${id}/follow-status`),
    // 关注（幂等）：{followed, already}
    follow: (id) => http.post(`/users/${id}/follow`),
    // 取关（未关注 404，服务端软删除保留关系行）
    unfollow: (id) => http.delete(`/users/${id}/follow`),
    // 主页三板块公开设置：{showReviews, showCheckins, showPosts}（布尔或 0/1，可只传一项）
    update_visibility: (d) => http.put('/me/profile-visibility', d),
};

// 社区聚合流：type=all|review|post · sort=hot|latest|following · mine=1 只看我的
export const api_community = {
    feed: (params) => http.get('/community/feed', { params }),
};

export const api_content = {
    // 点位列表：type 为 0-3 数字（不传返回全部）；sort 维度排序
    // comprehensive 综合 / taste 口味 / portion 份量 / price 价格 / queue 排队 / env 环境 / delivery 配送 / package 包装
    canteens: (params) => http.get('/canteens', { params }),
    canteen_detail: (id) => http.get(`/canteens/${id}`),
    station_detail: (id) => http.get(`/stations/${id}`),
    // 档口轻量列表（AC07 对比选择器池）：在架档口全量 + 所属点位名 + 聚合分
    stations: () => http.get('/stations'),
    // 档口横向对比（AC07）：ids 为 2~4 个档口 id 数组，按入参顺序返回含 dimScores 的对比行
    stations_compare: (ids) => http.get('/stations/compare', { params: { ids: ids.join(',') } }),
    dishes: (params) => http.get('/dishes', { params }),
    dish_detail: (id) => http.get(`/dishes/${id}`),
    categories: () => http.get('/categories'),
    // 评分维度配置（按点位类型动态返回）
    dimensions: (type, with_data) => http.get('/dimensions', { params: { type, withData: with_data ? 1 : undefined } }),
    // 统一搜索：返回点位 / 档口 / 菜品三分组
    search_all: (q) => http.get('/search', { params: { q } }),
    // 热搜词（取自真实数据，保证点开有结果）：string[]
    hot_keywords: () => http.get('/search/hot'),
    // 筛选项可用性（按真实数据统计：点位类型/营业状态/推荐菜/品类）
    filter_options: () => http.get('/filters/options'),
    // 筛选关键词（口味 / 忌口，后台可配置）：{taste: string[], taboo: string[]}
    filter_keywords: () => http.get('/filters/keywords'),
    // 推荐：高分口碑 top + 个性化 forYou
    recommendations: () => http.get('/recommendations'),
    // 校园口碑榜：按档口聚合期间内真实评价（period: day/week/all；dim: hot/score/like）
    rankings: (params) => http.get('/rankings', { params }),
    // 点位提交（新点位 / 新窗口 / 改信息）
    submit_point: (data) => http.post('/points-submit', data),
    // 我的点位提交记录（T-30；AC09 审核状态回写）：分页 {page,size}
    my_point_submits: (params) => http.get('/me/point-submits', { params }),
};

export const api_review = {
    list: (params) => http.get('/reviews', { params }),
    get: (id) => http.get(`/reviews/${id}`),
    create: (data) => http.post('/reviews', data),
    update: (id, data) => http.put(`/reviews/${id}`, data),
    remove: (id) => http.delete(`/reviews/${id}`),
    // 投票状态与投票均以服务端 review_vote 为准；value: 1=有用 -1=没用 0=撤销
    vote_status: (id) => http.get(`/reviews/${id}/vote-status`),
    vote: (id, value) => http.post(`/reviews/${id}/vote`, { value }),
    // 点赞/取消赞 toggle：返回 {liked, likeCount}
    like: (id) => http.post(`/reviews/${id}/like`),
    appeal: (id) => http.post(`/reviews/${id}/appeal`),
    reply: (id, content) => http.post(`/reviews/${id}/reply`, { content }),
    // 评价评论列表（单层，返回 {available, list, total}）
    comments: (id) => http.get(`/reviews/${id}/comments`),
    // 评价评论发布（与 reply 同后端口径，统一走评论服务）
    comment: (id, data) => http.post(`/reviews/${id}/comments`, data),
    my_reviews: () => http.get('/me/reviews'),
};

// AI 助手「福宝」：问答 + 历史 + 用户自配（多供应商：openai 兼容 / anthropic 原生）
export const api_ai = {
    // 问答：后端 LLM 超时默认 60s，前端必须放宽（默认 15s 会先超时→误判 AI 不可用并降级，r89 修复）
    ask: (question) => http.post('/ai/ask', { question }, { timeout: 70000 }),
    history: () => http.get('/ai/history'),
    /* 历史对话管理：删除单条 / 清空全部（仅本人记录） */
    delete_history: (id) => http.delete(`/ai/history/${id}`),
    clear_history: () => http.delete('/ai/history'),
    // 供应商注册表（启用项）：下拉与文档链接数据源，后台可维护
    providers: () => http.get('/ai/providers'),
    // 模型列表（r46 起多套配置可切换；密钥仅掩码，密文不出服务端）
    models: () => http.get('/ai/models'),
    add_model: (d) => http.post('/ai/models', d),
    update_model: (id, d) => http.put(`/ai/models/${id}`, d),
    delete_model: (id) => http.delete(`/ai/models/${id}`),
    select_model: (id) => http.put(`/ai/models/${id}/select`),
    /* 连通性测试（r89）：传 id 测已保存配置，或直接传表单值；不落库 */
    test_model: (d) => http.post('/ai/models/test', d, { timeout: 70000 }),
    /* 平台托管模型（后台配置，免密钥直接选用）：选用 / 移除引用 */
    select_platform: (id) => http.put(`/ai/platform-models/${id}/select`),
    remove_platform: (id) => http.delete(`/ai/platform-models/${id}`),
};

export const api_favorite = {
    set: (data) => http.post('/favorites', data).then((r) => { invalidate_page('/collection'); return r; }),
    // 我的收藏（T-09：params 支持 {listType, groupId} 过滤，均空则全量）
    mine: (params) => http.get('/me/favorites', { params }),
    // 单个对象收藏状态（详情页初始态）：{favored}
    status: (targetType, targetId) => http.get('/favorites/status', { params: { targetType, targetId } }),
    // 取消收藏（RESTful 删除）
    remove: (targetType, targetId) => http.delete(`/favorites/${targetType}/${targetId}`).then((r) => { invalidate_page('/collection'); return r; }),
    // 收藏分组（T-09；AC06）：列表带 fav_count；删组后组内收藏回落「想吃」
    groups: () => http.get('/me/favorite-groups'),
    create_group: (name) => http.post('/me/favorite-groups', { name }).then((r) => { invalidate_page('/collection'); return r; }),
    rename_group: (id, name) => http.put(`/me/favorite-groups/${id}`, { name }).then((r) => { invalidate_page('/collection'); return r; }),
    delete_group: (id) => http.delete(`/me/favorite-groups/${id}`).then((r) => { invalidate_page('/collection'); return r; }),
};

/* 每日签到（签到与商家打卡拆分）：状态 / 今日签到 */
export const api_signin = {
    status: () => http.get('/signin/status'),
    sign: () => http.post('/signin'),
};

/* 打卡（T-01；03 §5.9）：一人一点位一天一条；重复提交 409 + data.checkinId，带 again:true 另记一条 */
export const api_checkin = {
    create: (data) => http.post('/checkin', data),
    list: (params) => http.get('/checkin', { params }),
    // 打卡详情（动态引用跳转落点；visibility=2 仅作者本人可见）
    get: (id) => http.get(`/checkin/${id}`),
    // 日历聚合：month 为 'YYYY-MM'，返 {days:[{checkinDate,count,visibility,dishIds}]}
    calendar: (month) => http.get('/checkin/calendar', { params: { month } }),
    // 统计：{totalDays, monthDays, continuousDays, monthCanteens}，无记录各项为 0
    stats: () => http.get('/checkin/stats'),
    remove: (id) => http.delete(`/checkin/${id}`),
};

export const api_notification = {
    mine: () => http.get('/notifications'),
    read_all: () => http.post('/notifications/read'),
    // 单条已读（点击消息时调用）
    read_one: (id) => http.post(`/notifications/${id}/read`),
};

export const api_report = {
    create: (data) => http.post('/reports', data),
    // 我的举报记录（T-30）：分页 {page,size}，status open/resolved/rejected
    mine: (params) => http.get('/me/reports', { params }),
};

/* 个人贴图库（r52 手账贴纸）：上传自动抠图 / 列表 / 删除 */
export const api_sticker = {
    extract: (formData) => http.post('/stickers/extract', formData),
    list: () => http.get('/stickers'),
    remove: (id) => http.delete(`/stickers/${id}`),
};

/* 美食手账（r52 手账编辑器）：手账排版画布 CRUD + 自定义纸面背景上传 */
export const api_journal = {
    save_bg: (formData) => http.post('/journal/bg', formData),
    list: () => http.get('/journal'),
    get: (id) => http.get(`/journal/${id}`),
    create: (data) => http.post('/journal', data),
    update: (id, data) => http.put(`/journal/${id}`, data),
    remove: (id) => http.delete(`/journal/${id}`),
};


export const api_upload = {
    image: (formData) => http.post('/uploads', formData),
};

export const api_admin = {
    audit_list: (page) => http.get('/admin/audit/pending', { params: { page } }),
    audit_handle: (id, data) => http.post(`/admin/audit/${id}`, data),
    canteens: () => http.get('/admin/canteens'),
    create_canteen: (d) => http.post('/admin/canteens', d),
    update_canteen: (id, d) => http.put(`/admin/canteens/${id}`, d),
    set_canteen_status: (id, enabled) => http.put(`/admin/canteens/${id}/status`, { enabled }),
    update_position: (id, d) => http.put(`/admin/canteens/${id}/position`, d),
    stations: () => http.get('/admin/stations'),
    create_station: (d) => http.post('/admin/stations', d),
    update_station: (id, d) => http.put(`/admin/stations/${id}`, d),
    delete_station: (id) => http.delete(`/admin/stations/${id}`),
    set_station_status: (id, status) => http.put(`/admin/stations/${id}/status`, { status }),
    set_station_manager: (id, userId) => http.put(`/admin/stations/${id}/manager`, { userId }),
    dishes: (q) => http.get('/admin/dishes', { params: { q } }),
    create_dish: (d) => http.post('/admin/dishes', d),
    update_dish: (id, d) => http.put(`/admin/dishes/${id}`, d),
    set_dish_status: (id, status) => http.put(`/admin/dishes/${id}/status`, { status }),
    reports: (status) => http.get('/admin/reports', { params: { status } }),
    handle_report: (id, d) => http.post(`/admin/reports/${id}/handle`, d),
    users: (q) => http.get('/admin/users', { params: { q } }),
    set_user_status: (id, d) => http.post(`/admin/users/${id}/status`, d),
    words: () => http.get('/admin/words'),
    add_word: (d) => http.post('/admin/words', d),
    delete_word: (id) => http.delete(`/admin/words/${id}`),
    posts: () => http.get('/admin/posts'),
    create_post: (d) => http.post('/admin/posts', d),
    delete_post: (id) => http.delete(`/admin/posts/${id}`),
    recalc: () => http.post('/admin/maintenance/recalc'),
    dashboard: () => http.get('/admin/dashboard'),
};

/* 成长任务（T-20）：{daily:[...], growth:[...], coins} */
export const api_task = {
    mine: () => http.get('/me/tasks'),
    claim: (id) => http.post(`/tasks/${id}/claim`),
};

/* 宠物养成（r78）：状态 / 喂食 / 装扮 / 广场 */
export const api_pet = {
    state: () => http.get('/me/pet'),
    feed: () => http.post('/me/pet/feed'),
    wear: (dress_id) => http.post('/me/pet/dress', { dress_id }),
    rename: (name) => http.put('/me/pet/name', { name }),
    community: () => http.get('/pet/community'),
};

/* 社区动态（r78）：发布 / 列表 / 详情 / 点赞 / 删除 */
export const api_post = {
    list: (params) => http.get('/posts', { params }),
    create: (data) => http.post('/posts', data),
    get: (id) => http.get(`/posts/${id}`),
    // 编辑自己的动态（正文 / 媒体 / 话题 / 引用 / 可见范围）
    update: (id, data) => http.put(`/posts/${id}`, data),
    like: (id) => http.post(`/posts/${id}/like`),
    remove: (id) => http.delete(`/posts/${id}`),
    comments: (id) => http.get(`/posts/${id}/comments`),
    comment: (id, data) => http.post(`/posts/${id}/comments`, data),
};

/* 草稿箱（T-17）：后端 draft 表为唯一事实源，前端不再用 localStorage 存业务草稿 */
export const api_draft = {
    // {available, list, total, max}；表未就绪时 available=false、list=[]
    list: () => http.get('/me/drafts'),
    get: (id) => http.get(`/me/drafts/${id}`),
    // draftType: 1点评 2动态 3长帖 4手账转帖；payload 为 JSON 对象快照
    create: (draftType, payload) => http.post('/me/drafts', { draftType, payload }),
    update: (id, draftType, payload) => http.put(`/me/drafts/${id}`, { draftType, payload }),
    remove: (id) => http.delete(`/me/drafts/${id}`),
};

/* 个人统计与头衔进度（T-21） */
export const api_me = {
    stats: () => http.get('/me/stats'),
};

/* 个人数据导出 / 删除（T-16）：scope 缺省 all */
export const api_privacy = {
    export_mine: (scope = 'all') => http.get('/me/export', { params: { scope } }),
    delete_mine: (scopes) => http.delete('/me/data', { data: { scopes, confirm: true } }),
};

export const api_manager = {
    summary: (stationId) => http.get(`/manager/stations/${stationId}/summary`),
    create_post: (stationId, d) => http.post(`/manager/stations/${stationId}/posts`, d),
};
