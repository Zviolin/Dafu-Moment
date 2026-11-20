-- 022_review_vote.sql
-- 点评「有用 / 没用」投票状态落库：同一用户对同一评价只保留一条当前投票
-- 取代前端 localStorage 去重，切换 1 -> -1 或撤销时服务端按旧值算增量
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `review_vote` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '投票标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '投票用户',
  `review_id` BIGINT UNSIGNED NOT NULL COMMENT '评价标识',
  `value` TINYINT NOT NULL COMMENT '1=有用 -1=没用',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '首次投票时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近投票时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_review_vote_user` (`review_id`, `user_id`),
  KEY `idx_review_vote_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='点评投票状态（review_vote）';
