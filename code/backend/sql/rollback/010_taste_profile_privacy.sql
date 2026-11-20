-- 010 回滚：删除 T-12 / T-15 两张可选表（仅在确认无数据依赖时执行）
DROP TABLE IF EXISTS `taste_profile`;
DROP TABLE IF EXISTS `privacy_setting`;
