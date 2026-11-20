-- 019_filter_layout.sql
-- 筛选面板分组布局：把系统分组（点位类型 / 人均 / 评分）纳入后台可配置顺序
-- 默认顺序：点位类型 → 人均 → 评分 → 口味 → 忌口；后台改排序号 / 名称 / 启用即生效
SET NAMES utf8mb4;

INSERT INTO filter_group (group_key, label, sort, enabled) VALUES
    ('canteen_type', '点位类型', 10, 1),
    ('price', '人均价格', 20, 1),
    ('rating', '评分', 30, 1),
    ('taste', '口味', 40, 1),
    ('taboo', '忌口', 50, 1)
ON DUPLICATE KEY UPDATE label = VALUES(label), sort = VALUES(sort);

-- 排序维度默认去掉没有独立评分支撑的「环境」维度（后台仍可自行新增）
DELETE FROM review_dimension WHERE dimension_key = 'env';
