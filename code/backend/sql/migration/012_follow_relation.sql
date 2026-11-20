-- 012：关注关系表（T-14）
-- 背景：follow.service.js 与社区「关注」流、个人主页关注/粉丝计数早已实现，
-- 但主库 init.sql 一直未落 follow_relation 表，导致接口恒定返回 available=false。
-- 本脚本幂等（IF NOT EXISTS），新库直接执行 init.sql 即可；DDL 与 init.sql 保持一致。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

CREATE TABLE IF NOT EXISTS `follow_relation` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '关注标识',
    `follower_id` BIGINT UNSIGNED NOT NULL COMMENT '关注人（发起方）',
    `followee_id` BIGINT UNSIGNED NOT NULL COMMENT '被关注人',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
    `deleted_at` DATETIME NULL COMMENT '软删除时间：NULL=有效（取消关注=写入 deleted_at）',
    `valid_flag` BIGINT GENERATED ALWAYS AS (IF(`deleted_at` IS NULL, 1, NULL)) STORED COMMENT '有效行标志',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_follow` (`follower_id`, `followee_id`, `valid_flag`),
    KEY `idx_follow_followee` (`followee_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '关注关系（follow_relation）；互关=双向两行';
