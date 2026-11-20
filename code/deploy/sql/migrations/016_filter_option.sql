-- 016：筛选关键词配置表（口味 / 忌口由后台维护）
-- 背景：搜索结果页筛选面板的口味、忌口关键词原为前端硬编码，需支持后台增删改。
-- 中文数据行由 seed.js 参数化插入（initdb 通道按 latin1 解析会损坏中文），此处只建表。
-- 可重复执行：CREATE TABLE IF NOT EXISTS 幂等；新库直接执行 init.sql（同 DDL 已并入）。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `filter_option` (
    `id` INT PRIMARY KEY AUTO_INCREMENT COMMENT '主键标识',
    `group_key` VARCHAR(16) NOT NULL DEFAULT 'taste' COMMENT '分组：taste 口味 / taboo 忌口',
    `name` VARCHAR(20) NOT NULL COMMENT '关键词（前台筛选胶囊文案）',
    `sort` INT NOT NULL DEFAULT 0 COMMENT '展示顺序（升序）',
    `enabled` TINYINT NOT NULL DEFAULT 1 COMMENT '1 启用 / 0 停用（停用后前台不展示）',
    UNIQUE KEY `uk_group_name` (`group_key`, `name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
