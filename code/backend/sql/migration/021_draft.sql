-- 021_draft.sql
-- T-17 草稿箱：draft 表为草稿业务唯一事实源；前端不再用 localStorage 存业务草稿
-- 与 db3_00_create_tables.sql 中 draft 定义保持一致，可在既有 35 表库上幂等执行
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `draft` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '草稿标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '草稿归属用户',
  `draft_type` TINYINT NOT NULL COMMENT '1=点评 2=动态 3=长帖 4=手账转帖',
  `payload` JSON NOT NULL COMMENT '草稿整体快照（图片为 object_key 数组）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近保存时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  KEY `idx_draft_user_type` (`user_id`, `draft_type`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='草稿（draft）';
