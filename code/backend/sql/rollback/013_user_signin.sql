-- 013 回滚：移除每日签到表
-- 与 013_user_signin.sql 对应；IF EXISTS 保证可重复执行。
-- 注意：删除后签到与连续天数数据不可恢复。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

DROP TABLE IF EXISTS `user_signin`;
