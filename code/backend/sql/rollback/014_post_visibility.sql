-- 014 回滚：移除动态可见范围列
-- 与 014_post_visibility.sql 对应；IF EXISTS 保证可重复执行。

SET @pv_drop_post_vis = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post' AND COLUMN_NAME = 'visibility'
), 'ALTER TABLE `post` DROP COLUMN `visibility`', 'DO 0');
PREPARE pv_drop_post_vis_stmt FROM @pv_drop_post_vis;
EXECUTE pv_drop_post_vis_stmt;
DEALLOCATE PREPARE pv_drop_post_vis_stmt;
