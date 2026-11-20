-- 011：个人主页三板块公开开关（点评 / 打卡 / 动态）
-- 背景：个人主页新增 点评/打卡/动态 三 Tab 与「主页设置」，需要按用户逐项控制对外可见性。
-- 复用 privacy_setting 表，不新建表；三列默认 1（公开），与「新增功能默认公开」口径一致。
-- 可重复执行：加列前用 information_schema 判断（MySQL 8.0 无 ADD COLUMN IF NOT EXISTS）；
-- privacy_setting 不存在时先按 init.sql 同构建表，保证旧库也能一次执行成功。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

CREATE TABLE IF NOT EXISTS `privacy_setting` (
    `id` INT NOT NULL AUTO_INCREMENT COMMENT '主键标识',
    `user_id` INT NOT NULL COMMENT '设置归属用户（user.id）',
    `behavior_analysis_allowed` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '行为数据授权（画像与个性化推送）',
    `notification_enabled` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '通知总开关（按类型细分见 notification.service）',
    `matching_allowed` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '饭搭子匹配（首版默认关闭）',
    `diet_authorized` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '饮食数据授权（AI 膳食计划）',
    `deleted_at` DATETIME NULL COMMENT '软删除时间（重置设置后置位）',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_privacy_user` (`user_id`) COMMENT '一人一份（软删除复活靠 id 定位）',
    KEY `idx_privacy_deleted` (`deleted_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '隐私与通知授权（T-15）';

SET @pv_reviews_sql = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_reviews'
), 'DO 0', 'ALTER TABLE `privacy_setting` ADD COLUMN `show_reviews` TINYINT(1) NOT NULL DEFAULT 1 COMMENT ''个人主页公开点评板块：1 公开 / 0 隐藏'' AFTER `diet_authorized`');
PREPARE pv_reviews_stmt FROM @pv_reviews_sql;
EXECUTE pv_reviews_stmt;
DEALLOCATE PREPARE pv_reviews_stmt;

SET @pv_checkins_sql = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_checkins'
), 'DO 0', 'ALTER TABLE `privacy_setting` ADD COLUMN `show_checkins` TINYINT(1) NOT NULL DEFAULT 1 COMMENT ''个人主页公开打卡板块：1 公开 / 0 隐藏'' AFTER `show_reviews`');
PREPARE pv_checkins_stmt FROM @pv_checkins_sql;
EXECUTE pv_checkins_stmt;
DEALLOCATE PREPARE pv_checkins_stmt;

SET @pv_posts_sql = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_posts'
), 'DO 0', 'ALTER TABLE `privacy_setting` ADD COLUMN `show_posts` TINYINT(1) NOT NULL DEFAULT 1 COMMENT ''个人主页公开动态板块：1 公开 / 0 隐藏'' AFTER `show_checkins`');
PREPARE pv_posts_stmt FROM @pv_posts_sql;
EXECUTE pv_posts_stmt;
DEALLOCATE PREPARE pv_posts_stmt;
