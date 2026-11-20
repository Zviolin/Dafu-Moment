-- 回滚 021_draft.sql：仅删草稿表，不影响其他业务数据
SET NAMES utf8mb4;

DROP TABLE IF EXISTS `draft`;
