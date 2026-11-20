-- 014：动态可见范围（公开 / 仅关注 / 仅自己）
-- 背景：发动态页已有可见范围选择，但 post 表一直没落列，选项只存在前端。
-- 取值：1 公开 / 2 仅关注（作者粉丝可见）/ 3 仅自己
-- 可重复执行：加列前用 information_schema 判断；新库直接执行 init.sql（同 DDL 已并入）。

SET @pv_post_vis = IF(EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post' AND COLUMN_NAME = 'visibility'
), 'DO 0', 'ALTER TABLE `post` ADD COLUMN `visibility` TINYINT NOT NULL DEFAULT 1 COMMENT ''可见范围：1 公开 / 2 仅关注 / 3 仅自己'' AFTER `status`');
PREPARE pv_post_vis_stmt FROM @pv_post_vis;
EXECUTE pv_post_vis_stmt;
DEALLOCATE PREPARE pv_post_vis_stmt;
