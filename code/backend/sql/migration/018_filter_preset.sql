-- 018：筛选常驻档位表（人均价格 / 评分的可直选档位由后台维护）
-- 背景：人均与评分既要能一键选常用档位，也要能自定义区间；常用档位放后台配置。
-- CREATE TABLE IF NOT EXISTS + INSERT IGNORE 幂等，可重复执行。

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `filter_preset` (
    `id` INT PRIMARY KEY AUTO_INCREMENT COMMENT '主键标识',
    `kind` VARCHAR(16) NOT NULL COMMENT '档位类型：price 人均 / rating 评分',
    `label` VARCHAR(20) NOT NULL COMMENT '档位文案（前台筛选胶囊）',
    `lo` DECIMAL(5, 1) NULL COMMENT '下限；评分档位只填下限表示「不低于」',
    `hi` DECIMAL(5, 1) NULL COMMENT '上限；空表示无上限',
    `sort` INT NOT NULL DEFAULT 0 COMMENT '展示顺序（升序）',
    `enabled` TINYINT NOT NULL DEFAULT 1 COMMENT '1 启用 / 0 停用（停用后前台不展示）',
    UNIQUE KEY `uk_kind_label` (`kind`, `label`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

INSERT IGNORE INTO `filter_preset` (`kind`, `label`, `lo`, `hi`, `sort`, `enabled`) VALUES
('price', '10元内', 0, 10, 10, 1),
('price', '10-20元', 10, 20, 20, 1),
('price', '20-30元', 20, 30, 30, 1),
('price', '30-50元', 30, 50, 40, 1),
('price', '50元以上', 50, NULL, 50, 1),
('rating', '4.5分以上', 4.5, NULL, 10, 1),
('rating', '4.0分以上', 4.0, NULL, 20, 1),
('rating', '3.5分以上', 3.5, NULL, 30, 1);
