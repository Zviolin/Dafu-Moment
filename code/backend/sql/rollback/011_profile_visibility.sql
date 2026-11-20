-- 011 回滚：移除个人主页三板块公开开关列
-- 与 011_profile_visibility.sql 对应；删列前同样用 information_schema 判断，可重复执行。
-- 在已选中的库上执行（不含 CREATE DATABASE 或 USE）。

SET @pv_drop_posts = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_posts'
), 'ALTER TABLE `privacy_setting` DROP COLUMN `show_posts`', 'DO 0');
PREPARE pv_drop_posts_stmt FROM @pv_drop_posts;
EXECUTE pv_drop_posts_stmt;
DEALLOCATE PREPARE pv_drop_posts_stmt;

SET @pv_drop_checkins = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_checkins'
), 'ALTER TABLE `privacy_setting` DROP COLUMN `show_checkins`', 'DO 0');
PREPARE pv_drop_checkins_stmt FROM @pv_drop_checkins;
EXECUTE pv_drop_checkins_stmt;
DEALLOCATE PREPARE pv_drop_checkins_stmt;

SET @pv_drop_reviews = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'privacy_setting' AND COLUMN_NAME = 'show_reviews'
), 'ALTER TABLE `privacy_setting` DROP COLUMN `show_reviews`', 'DO 0');
PREPARE pv_drop_reviews_stmt FROM @pv_drop_reviews;
EXECUTE pv_drop_reviews_stmt;
DEALLOCATE PREPARE pv_drop_reviews_stmt;
