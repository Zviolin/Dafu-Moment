-- 020_sort_priority_groups.sql
-- 筛选面板新增「排序」「优先」两组：两页面板都展示，内容由前台固定渲染（系统分组）
-- 默认顺序：在口味 / 忌口之后（排序 60 / 优先 70）；后台可改名称、排序号与启用状态
SET NAMES utf8mb4;

INSERT INTO filter_group (group_key, label, sort, enabled) VALUES
    ('sort', '排序', 60, 1),
    ('priority', '优先', 70, 1)
ON DUPLICATE KEY UPDATE label = VALUES(label), sort = VALUES(sort);
