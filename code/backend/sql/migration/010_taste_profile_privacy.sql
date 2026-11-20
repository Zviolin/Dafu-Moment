-- 010：五维口味画像表 + 隐私授权表（T-12 / AC17、T-15）
-- 背景：taste.service.js 与 settings.service.js 早已实现完整读写，但两张表从未建过
-- （D1-C 接口契约 §9.2 提到本文件，实际未创建），接口因此返回 persisted=false / available=false，
-- 功能「能调通但不落库」。本脚本幂等，新库也可直接执行 init.sql（同 DDL 已并入）。
USE dafu;

-- =========================================================
-- 五维口味画像（T-12 / AC17）：辣度 / 口味风格 / 消费倾向 / 常见场景 / 排队接受度
-- user_id 唯一：软删除后服务层优先复活原行，避免撞唯一键
CREATE TABLE IF NOT EXISTS `taste_profile` (
    `id` INT NOT NULL AUTO_INCREMENT COMMENT '主键标识',
    `user_id` INT NOT NULL COMMENT '画像归属用户（user.id）',
    `spice_level` TINYINT NOT NULL DEFAULT 1 COMMENT '辣度偏好 1-5（1 完全不辣 / 5 无辣不欢）',
    `taste_style` VARCHAR(32) NOT NULL DEFAULT '均衡多元' COMMENT '口味风格（高频口味标签聚合）',
    `spend_tendency` VARCHAR(32) NOT NULL DEFAULT '均衡消费' COMMENT '消费倾向（人均价格分档）',
    `common_scene` VARCHAR(32) NOT NULL DEFAULT '待积累' COMMENT '常见场景（就餐场景聚合）',
    `queue_tolerance` VARCHAR(32) NOT NULL DEFAULT '待积累' COMMENT '排队接受度（排队维度均分分档）',
    `mbti_code` VARCHAR(8) NULL COMMENT '饭 MBTI 编码（4 位字母，来自 /ai/mbti）',
    `deleted_at` DATETIME NULL COMMENT '软删除时间（用户删除画像后置位）',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_taste_user` (`user_id`) COMMENT '一人一份（软删除复活靠 id 定位）',
    KEY `idx_taste_deleted` (`deleted_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '五维口味画像（T-12/AC17）';

-- =========================================================
-- 隐私与通知授权（T-15）：设置页开关落库；表/列缺失时服务层按「允许」降级，主链路不中断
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
