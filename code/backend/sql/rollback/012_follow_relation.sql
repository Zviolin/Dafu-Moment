-- 012 回滚：移除关注关系表
-- 与 012_follow_relation.sql 对应；IF EXISTS 保证可重复执行。
-- 注意：删除后关注/粉丝数据不可恢复，仅用于确认无业务依赖的环境。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

DROP TABLE IF EXISTS `follow_relation`;
