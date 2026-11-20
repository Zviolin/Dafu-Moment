-- 015 回滚：移除动态媒体列表列
-- 与 015_post_media.sql 对应；IF EXISTS 保证可重复执行。

SET @pv_drop_post_media = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post' AND COLUMN_NAME = 'media'
), 'ALTER TABLE `post` DROP COLUMN `media`', 'DO 0');
PREPARE pv_drop_post_media_stmt FROM @pv_drop_post_media;
EXECUTE pv_drop_post_media_stmt;
DEALLOCATE PREPARE pv_drop_post_media_stmt;
