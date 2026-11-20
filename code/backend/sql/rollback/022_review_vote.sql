-- 回滚 022_review_vote.sql：仅删投票状态表，review.up_count / down_count 计数不回滚
SET NAMES utf8mb4;

DROP TABLE IF EXISTS `review_vote`;
