-- 015：动态有序媒体列表（图片 + 手账图）
-- 背景：手账改为和普通图片一样参与动态图片序列，需要保留用户拖动后的顺序。
-- media 结构：[{kind:"image", key:"..."} | {kind:"journal", id:1, journal:{bg,bg_src,cover,date,layout}}]
-- 兼容：media 为空时前端回退到 images 字符串数组。
-- 可重复执行：加列前用 information_schema 判断；新库直接执行 init.sql（同 DDL 已并入）。

SET @pv_post_media = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post' AND COLUMN_NAME = 'media'
), 'DO 0', 'ALTER TABLE `post` ADD COLUMN `media` JSON NULL COMMENT ''有序媒体列表：图片 / 手账图'' AFTER `images`');
PREPARE pv_post_media_stmt FROM @pv_post_media;
EXECUTE pv_post_media_stmt;
DEALLOCATE PREPARE pv_post_media_stmt;
