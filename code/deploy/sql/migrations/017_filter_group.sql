-- 017：筛选分组配置表（分组名称 / 排序 / 启用由后台维护）
-- 背景：搜索页筛选面板的口味、忌口分组原为前端硬编码，需支持后台改名、调序、停用与新增分组。
-- 中文数据行由 seed.js 参数化插入，此处只建表；CREATE TABLE IF NOT EXISTS 幂等。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `filter_group` (
    `id` INT PRIMARY KEY AUTO_INCREMENT COMMENT '主键标识',
    `group_key` VARCHAR(16) NOT NULL COMMENT '分组标识（与 filter_option.group_key 对应）',
    `label` VARCHAR(12) NOT NULL COMMENT '分组名称（前台筛选面板左侧分类文案）',
    `sort` INT NOT NULL DEFAULT 0 COMMENT '展示顺序（升序）',
    `enabled` TINYINT NOT NULL DEFAULT 1 COMMENT '1 启用 / 0 停用（停用后前台不展示）',
    UNIQUE KEY `uk_group_key` (`group_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
