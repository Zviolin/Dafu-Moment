/**
 * 管理后台 API（admin 视图专用，与 api/index.js 解耦；snake_case 命名）
 * v2.0：新增点位提交审核；看板/审核队列对齐维度化新口径
 */
import http from './http';

export const api_admin = {
    /* ---- 数据看板 ---- */
    dashboard: () => http.get('/admin/dashboard'),
    recalc: () => http.post('/admin/maintenance/recalc'),

    /* ---- 审核队列（待人工评价） ---- */
    audit_list: (page) => http.get('/admin/audit/pending', { params: { page } }),
    audit_handle: (id, data) => http.post(`/admin/audit/${id}`, data),

    /* ---- 点位提交审核（v2.0 新增：用户众包报点位/档口/菜品） ---- */
    point_submits: (status = 0, page, size) => http.get('/admin/point-submits', { params: { status, page, size } }),
    approve_point_submit: (id, comment) => http.post(`/admin/point-submits/${id}/approve`, { comment: comment || '' }),
    reject_point_submit: (id, comment) => http.post(`/admin/point-submits/${id}/reject`, { comment }),

    /* ---- 内容维护：点位（食堂） ---- */
    canteens: () => http.get('/admin/canteens'),
    create_canteen: (d) => http.post('/admin/canteens', d),
    update_canteen: (id, d) => http.put(`/admin/canteens/${id}`, d),
    set_canteen_status: (id, enabled) => http.put(`/admin/canteens/${id}/status`, { enabled }),
    update_position: (id, d) => http.put(`/admin/canteens/${id}/position`, d),

    /* ---- 排序维度（点位列表排序关键词，前台按此渲染） ---- */
    dimensions: () => http.get('/admin/dimensions'),
    create_dimension: (d) => http.post('/admin/dimensions', d),
    update_dimension: (id, d) => http.put(`/admin/dimensions/${id}`, d),
    delete_dimension: (id) => http.delete(`/admin/dimensions/${id}`),

    /* ---- 筛选分组（分组名称 / 排序 / 启用，前台筛选面板按此渲染） ---- */
    filter_groups: () => http.get('/admin/filter-groups'),
    create_filter_group: (d) => http.post('/admin/filter-groups', d),
    update_filter_group: (id, d) => http.put(`/admin/filter-groups/${id}`, d),
    delete_filter_group: (id) => http.delete(`/admin/filter-groups/${id}`),

    /* ---- 筛选关键词（口味 / 忌口，前台筛选面板直接消费） ---- */
    filter_options: () => http.get('/admin/filter-options'),
    create_filter_option: (d) => http.post('/admin/filter-options', d),
    update_filter_option: (id, d) => http.put(`/admin/filter-options/${id}`, d),
    delete_filter_option: (id) => http.delete(`/admin/filter-options/${id}`),

    /* ---- 筛选常驻档位（人均 / 评分可直接点选的档位，前台筛选面板直接消费） ---- */
    filter_presets: () => http.get('/admin/filter-presets'),
    create_filter_preset: (d) => http.post('/admin/filter-presets', d),
    update_filter_preset: (id, d) => http.put(`/admin/filter-presets/${id}`, d),
    delete_filter_preset: (id) => http.delete(`/admin/filter-presets/${id}`),

    /* ---- 内容维护：档口（窗口） ---- */
    stations: () => http.get('/admin/stations'),
    create_station: (d) => http.post('/admin/stations', d),
    update_station: (id, d) => http.put(`/admin/stations/${id}`, d),
    delete_station: (id) => http.delete(`/admin/stations/${id}`),
    set_station_status: (id, status) => http.put(`/admin/stations/${id}/status`, { status }),
    set_station_manager: (id, userId) => http.put(`/admin/stations/${id}/manager`, { userId }),

    /* ---- 内容维护：菜品 ---- */
    dishes: (q) => http.get('/admin/dishes', { params: { q } }),
    create_dish: (d) => http.post('/admin/dishes', d),
    update_dish: (id, d) => http.put(`/admin/dishes/${id}`, d),
    set_dish_status: (id, status) => http.put(`/admin/dishes/${id}/status`, { status }),

    /* ---- 内容维护：档口公告 ---- */
    posts: () => http.get('/admin/posts'),
    create_post: (d) => http.post('/admin/posts', d),
    delete_post: (id) => http.delete(`/admin/posts/${id}`),

    /* ---- 社区治理：举报处理 ---- */
    reports: (status = 'open', page, size) => http.get('/admin/reports', { params: { status, page, size } }),
    handle_report: (id, d) => http.post(`/admin/reports/${id}/handle`, d),

    /* ---- 社区治理：用户禁言/封禁/恢复 ---- */
    users: (q) => http.get('/admin/users', { params: { q } }),
    set_user_status: (id, d) => http.post(`/admin/users/${id}/status`, d),
    // 账户内容概览（点评 / 动态 / 打卡）
    user_content: (id) => http.get(`/admin/users/${id}/content`),

    /* ---- 社区内容管理：动态 / 点评 / 打卡 ---- */
    community_posts: (params) => http.get('/admin/community/posts', { params }),
    delete_community_post: (id) => http.delete(`/admin/community/posts/${id}`),
    reviews: (params) => http.get('/admin/reviews', { params }),
    delete_review: (id) => http.delete(`/admin/reviews/${id}`),
    checkins: (params) => http.get('/admin/checkins', { params }),
    delete_checkin: (id) => http.delete(`/admin/checkins/${id}`),

    /* ---- 社区治理：敏感词库（level 1 替换 / 2 进人工 / 3 拦截） ---- */
    words: () => http.get('/admin/words'),
    add_word: (d) => http.post('/admin/words', d),
    delete_word: (id) => http.delete(`/admin/words/${id}`),

    /* ---- SSO 账号管理（r80：福大统一身份口令托管，重置/指定新口令） ---- */
    fzu_accounts: (params) => http.get('/admin/fzu-accounts', { params }),
    reset_fzu_password: (uid, newPassword) => http.put(`/admin/fzu-accounts/${uid}/password`, { newPassword: newPassword || '' }),

    /* ---- AI 供应商注册表（r45：模型设置下拉/文档链接数据源） ---- */
    ai_providers: () => http.get('/admin/ai-providers'),
    create_ai_provider: (d) => http.post('/admin/ai-providers', d),
    update_ai_provider: (id, d) => http.put(`/admin/ai-providers/${id}`, d),
    delete_ai_provider: (id) => http.delete(`/admin/ai-providers/${id}`),

    /* ---- 平台托管模型（r52：后台配置含密钥，前台用户免配置直接选用） ---- */
    platform_models: () => http.get('/admin/platform-models'),
    // 平台模型连通性测试（r89）：已保存配置传 id（可复用原密钥），新配置直接传表单值；真实请求放宽超时
    test_platform_model: (d) => http.post('/admin/platform-models/test', d, { timeout: 70000 }),
    create_platform_model: (d) => http.post('/admin/platform-models', d),
    update_platform_model: (id, d) => http.put(`/admin/platform-models/${id}`, d),
    delete_platform_model: (id) => http.delete(`/admin/platform-models/${id}`),
};
