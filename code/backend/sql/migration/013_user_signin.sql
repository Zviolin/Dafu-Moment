-- 013：每日签到表（签到与商家打卡拆分）
-- 背景：打卡（check_in）回归「商家页一键记录到访」，每日签到成为独立行为，
-- 需要独立的连续签到/金币奖励记录；签到同时绑定每日任务与宠物投喂道具。
-- 可重复执行：IF NOT EXISTS；新库直接执行 init.sql（同 DDL 已并入）。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

CREATE TABLE IF NOT EXISTS `user_signin` (
    `id` BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键标识',
    `user_id` BIGINT NOT NULL COMMENT '签到人（user.id）',
    `signin_date` DATE NOT NULL COMMENT '签到日期（+08:00 当日）',
    `streak` INT NOT NULL DEFAULT 1 COMMENT '连续签到天数（含当天；断签重置为 1）',
    `reward_coins` INT NOT NULL DEFAULT 0 COMMENT '本次签到发放金币',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    UNIQUE KEY `uk_signin_user_date` (`user_id`, `signin_date`) COMMENT '一人一天一条（幂等硬约束）',
    KEY `idx_signin_user` (`user_id`, `signin_date`) COMMENT '连续天数与最近签到查询'
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '每日签到（7 天周期奖励）';
