-- 023: 将 db3（数据库设计 3.0）独有 44 张表并入当前 dafu 运行库，形成 88 表并集。
-- 同名 34 张表字段与旧链不兼容，保持不变；旧链 131 条路由不受影响。
-- 来源：backend/sql/db3_00_create_tables.sql（逐字抽取，未改字段）。
-- 回滚：backend/sql/rollback/023_db3_union.sql

CREATE TABLE IF NOT EXISTS `achievement` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '成就定义标识',
  `metric_type` TINYINT NOT NULL COMMENT '1=打卡次数 2=不同点位数 3=评价数量 4=获赞数',
  `target_value` INT NOT NULL COMMENT '解锁目标值（拟定：100/30/50/500）',
  `title` VARCHAR(64) NOT NULL COMMENT '成就标题',
  `description` VARCHAR(255) NULL COMMENT '成就说明文案',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_achievement_metric` (`metric_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='成就定义（achievement）；四项指标（口径#5）';

CREATE TABLE IF NOT EXISTS `ai_chat_message` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '消息标识',
  `session_id` BIGINT UNSIGNED NOT NULL COMMENT '所属会话',
  `role` TINYINT NOT NULL DEFAULT 1 COMMENT '1=user 2=assistant 3=system',
  `content` TEXT NOT NULL COMMENT '消息内容',
  `tokens` INT NULL COMMENT '消息 token 数',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '消息时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  KEY `idx_ai_msg_session` (`session_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='AI 会话消息（ai_chat_message）';

CREATE TABLE IF NOT EXISTS `audit_record` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '审核记录标识',
  `biz_type` TINYINT NOT NULL COMMENT '1=点位 2=档口 3=菜品 4=纠错 5=帖子 6=评论 7=评价',
  `biz_id` BIGINT UNSIGNED NOT NULL COMMENT '审核目标ID（多态无外键）',
  `submitter_id` BIGINT UNSIGNED NOT NULL COMMENT '内容提交者',
  `auditor_id` BIGINT UNSIGNED NULL COMMENT '审核管理员（待审核时为空）',
  `status` TINYINT NOT NULL DEFAULT 0 COMMENT '0=待审核 1=通过 2=驳回',
  `reason` VARCHAR(255) NULL COMMENT '驳回/处置原因',
  `version` INT NOT NULL DEFAULT 1 COMMENT '第几次提交（重提+1）',
  `resubmit_from_id` BIGINT UNSIGNED NULL COMMENT '重提来源（被驳回记录）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '提交时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_audit_version` (`biz_type`, `biz_id`, `version`),
  KEY `idx_audit_biz` (`biz_type`, `biz_id`),
  KEY `idx_audit_status_time` (`status`, `created_at`),
  KEY `idx_audit_submitter` (`submitter_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='审核记录（audit_record）；E 审核：version + 重提链';

CREATE TABLE IF NOT EXISTS `browse_event` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '行为事件标识',
  `user_id` BIGINT UNSIGNED NULL COMMENT '行为用户（可空=游客）',
  `event_type` TINYINT NOT NULL COMMENT '行为类型（浏览点位/浏览菜品/搜索等，取值待产品定）',
  `biz_type` TINYINT NULL COMMENT '行为对象类型',
  `biz_id` BIGINT UNSIGNED NULL COMMENT '行为对象标识',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '行为时间（撤回授权后不再用于画像/推荐）',
  PRIMARY KEY (`id`),
  KEY `idx_browse_user_time` (`user_id`, `created_at`),
  KEY `idx_browse_biz` (`biz_type`, `biz_id`),
  KEY `idx_browse_type_time` (`event_type`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='浏览行为记录（browse_event）；日志型追加写，受隐私授权约束';

CREATE TABLE IF NOT EXISTS `business_info` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '信息标识',
  `location_id` BIGINT UNSIGNED NOT NULL COMMENT '所属点位（1:1）',
  `business_hours` VARCHAR(128) NULL COMMENT '营业时间文本',
  `business_status` TINYINT NOT NULL DEFAULT 1 COMMENT '0=停业/撤销 1=正常（点位营业状态唯一维护点，E 审核/B 2.0 去重）',
  `contact` VARCHAR(64) NULL COMMENT '对外联系方式',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_business_info_location` (`location_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='营业信息（business_info）';

CREATE TABLE IF NOT EXISTS `campus_auth` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '认证记录唯一标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '所属用户（0..1）',
  `student_no` VARCHAR(32) NOT NULL COMMENT '学号（唯一凭据，uk）',
  `status` TINYINT NOT NULL DEFAULT 0 COMMENT '0=未认证 1=已认证',
  `verified_at` DATETIME NULL COMMENT '认证通过时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_campus_auth_user` (`user_id`),
  UNIQUE KEY `uk_campus_auth_student_no` (`student_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='校园身份认证（campus_auth）；真实姓名不在本表：经 student_no JOIN mock_identity_dataset 取 real_name';

CREATE TABLE IF NOT EXISTS `check_in_dish` (
  `check_in_id` BIGINT UNSIGNED NOT NULL COMMENT '所属打卡',
  `dish_id` BIGINT UNSIGNED NOT NULL COMMENT '消费的菜品',
  `quantity` INT NULL DEFAULT 1 COMMENT '消费数量（B图4补）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`check_in_id`, `dish_id`),
  KEY `idx_cid_dish` (`dish_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='打卡菜品（check_in_dish）';

CREATE TABLE IF NOT EXISTS `check_in_image` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '图片行标识',
  `check_in_id` BIGINT UNSIGNED NOT NULL COMMENT '所属打卡',
  `object_key` VARCHAR(255) NOT NULL COMMENT 'MinIO 对象键（拍板0.4）',
  `sort` INT NULL COMMENT '展示顺序',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_check_in_image` (`check_in_id`, `object_key`),
  KEY `idx_check_in_image` (`check_in_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='打卡图片（check_in_image）';

CREATE TABLE IF NOT EXISTS `diet_plan` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '计划标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '计划归属用户',
  `period` TINYINT NOT NULL COMMENT '1=单日 3=三日 7=七日',
  `generation_method` TINYINT NOT NULL DEFAULT 1 COMMENT '1=规则 2=模板 3=AI',
  `status` TINYINT NOT NULL DEFAULT 1 COMMENT '生效/已过期/已废弃（取值待产品定，QC-20）',
  `estimated_budget` DECIMAL(10,2) NOT NULL COMMENT '计划总预算',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  KEY `idx_diet_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='饮食计划（diet_plan）';

CREATE TABLE IF NOT EXISTS `diet_plan_item` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '计划项标识',
  `plan_id` BIGINT UNSIGNED NOT NULL COMMENT '所属计划',
  `dish_id` BIGINT UNSIGNED NOT NULL COMMENT '安排的菜品（可跳详情）',
  `dining_date` DATE NOT NULL COMMENT '当日排期日期',
  `meal_type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=早 2=午 3=晚',
  `estimated_price` DECIMAL(10,2) NULL COMMENT '该餐估算价格',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  KEY `idx_dpi_plan_date` (`plan_id`, `dining_date`),
  KEY `idx_dpi_dish` (`dish_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='饮食计划项（diet_plan_item）';

CREATE TABLE IF NOT EXISTS `dietary_profile` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '档案标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '所属用户',
  `budget_min` DECIMAL(10,2) NULL COMMENT '预算下限',
  `budget_max` DECIMAL(10,2) NULL COMMENT '预算上限',
  `is_vegetarian` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '素食偏好：0=否 1=是',
  `taste_preference` VARCHAR(64) NULL COMMENT '口味偏好（自由文本）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_dietary_profile_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='饮食档案（dietary_profile）；忌口/过敏原见 dietary_restriction 子表';

CREATE TABLE IF NOT EXISTS `dietary_restriction` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '限制行标识',
  `dietary_profile_id` BIGINT UNSIGNED NOT NULL COMMENT '所属饮食档案',
  `type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=忌口 2=过敏原（分开标记 4.6(3)）',
  `word` VARCHAR(64) NOT NULL COMMENT '食材/词（如 香菜、虾）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_dietary_restriction` (`dietary_profile_id`, `type`, `word`),
  KEY `idx_dr_match` (`type`, `word`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='饮食限制（dietary_restriction）；过敏原为安全红线';

CREATE TABLE IF NOT EXISTS `dish_tag` (
  `dish_id` BIGINT UNSIGNED NOT NULL COMMENT '菜品',
  `tag_id` BIGINT UNSIGNED NOT NULL COMMENT '标签',
  PRIMARY KEY (`dish_id`, `tag_id`),
  KEY `idx_dish_tag_tag` (`tag_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='菜品标签（dish_tag）';

CREATE TABLE IF NOT EXISTS `footprint` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '足迹标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '足迹归属用户',
  `location_id` BIGINT UNSIGNED NOT NULL COMMENT '到访点位',
  `first_visit_at` DATETIME NOT NULL COMMENT '首次到访时间（重复打卡不更新）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_footprint` (`user_id`, `location_id`),
  KEY `idx_footprint_location` (`location_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='足迹（footprint）；E 轮：check_in.is_first_visit 已删';

CREATE TABLE IF NOT EXISTS `group_permission` (
  `group_id` BIGINT UNSIGNED NOT NULL COMMENT '组',
  `permission_id` BIGINT UNSIGNED NOT NULL COMMENT '权限',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  PRIMARY KEY (`group_id`, `permission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='组权限（group_permission）';

CREATE TABLE IF NOT EXISTS `group_role` (
  `group_id` BIGINT UNSIGNED NOT NULL COMMENT '组',
  `role_id` BIGINT UNSIGNED NOT NULL COMMENT '角色',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  PRIMARY KEY (`group_id`, `role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='组角色（group_role）';

CREATE TABLE IF NOT EXISTS `journal_image` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '图片行标识',
  `journal_id` BIGINT UNSIGNED NOT NULL COMMENT '所属手账',
  `object_key` VARCHAR(255) NOT NULL COMMENT 'MinIO 对象键（拍板0.4）',
  `sort` INT NULL COMMENT '展示顺序',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_journal_image` (`journal_id`, `object_key`),
  KEY `idx_journal_image` (`journal_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='手账图片（journal_image）';

CREATE TABLE IF NOT EXISTS `location` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '点位标识',
  `name` VARCHAR(128) NOT NULL COMMENT '点位名称',
  `address` VARCHAR(255) NULL COMMENT '详细地址文本',
  `scene_category_id` BIGINT UNSIGNED NULL COMMENT '所属场地分类',
  `canteen_id` BIGINT UNSIGNED NULL COMMENT '所属食区（可空=校外点位）',
  `map_location_id` BIGINT UNSIGNED NULL COMMENT '地图坐标（GCJ-02，经 map_location 关联）',
  `business_info_id` BIGINT UNSIGNED NULL COMMENT '营业信息（1:1，B图2）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  KEY `idx_location_canteen` (`canteen_id`),
  KEY `idx_location_scene` (`scene_category_id`),
  KEY `idx_location_name` (`name`),
  UNIQUE KEY `uk_location_map` (`map_location_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='点位（location）；营业状态唯一由 business_info 维护';

CREATE TABLE IF NOT EXISTS `map_location` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '坐标点唯一标识',
  `latitude` DECIMAL(10,7) NOT NULL COMMENT '纬度（GCJ-02 坐标系入库）',
  `longitude` DECIMAL(10,7) NOT NULL COMMENT '经度（GCJ-02 坐标系入库）',
  `description` VARCHAR(128) NULL COMMENT '位置描述文案',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='地图位置（map_location）';

CREATE TABLE IF NOT EXISTS `mock_identity_dataset` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '记录标识',
  `student_no` VARCHAR(32) NOT NULL COMMENT '学号',
  `real_name` VARCHAR(64) NOT NULL COMMENT '姓名（仅演示）',
  `class_name` VARCHAR(64) NOT NULL COMMENT '班级',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mock_student_no` (`student_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='模拟身份认证数据集（mock_identity_dataset）';

CREATE TABLE IF NOT EXISTS `operation_log` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '日志标识',
  `operator_id` BIGINT UNSIGNED NOT NULL COMMENT '操作管理员',
  `action_type` TINYINT NULL COMMENT '操作类型（审核/驳回/封禁/数据维护等，取值待产品定）',
  `biz_type` TINYINT NULL COMMENT '操作对象类型（多态）',
  `biz_id` BIGINT UNSIGNED NULL COMMENT '操作对象ID',
  `result` TINYINT NULL COMMENT '操作结果（取值待产品定）',
  `content` VARCHAR(255) NULL COMMENT '操作摘要',
  `reason` VARCHAR(255) NULL COMMENT '操作原因',
  `operated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '操作发生时间（区别于 created_at 落库时间）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '操作时间',
  PRIMARY KEY (`id`),
  KEY `idx_oplog_operator_time` (`operator_id`, `created_at`),
  KEY `idx_oplog_biz` (`biz_type`, `biz_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='操作日志（operation_log）';

CREATE TABLE IF NOT EXISTS `permission` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '权限标识',
  `perm_code` VARCHAR(128) NOT NULL COMMENT '权限编码（模块:子模块:操作）',
  `perm_name` VARCHAR(64) NOT NULL COMMENT '权限显示名',
  `parent_id` BIGINT UNSIGNED NULL COMMENT '父权限节点（树状）',
  `grantable` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否可再授权',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_permission_code` (`perm_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='权限（permission）；RBAC 以 B 方案为准';

CREATE TABLE IF NOT EXISTS `post_link` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '关联标识',
  `post_id` BIGINT UNSIGNED NOT NULL COMMENT '所属帖子',
  `biz_type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=点位 2=菜品',
  `biz_id` BIGINT UNSIGNED NOT NULL COMMENT '关联对象ID（多态无外键）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_post_link` (`post_id`, `biz_type`, `biz_id`),
  KEY `idx_post_link_biz` (`biz_type`, `biz_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='帖子关联（post_link）；多态，CON-23 级联软删';

CREATE TABLE IF NOT EXISTS `preference_analysis` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '分析记录标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '分析归属用户',
  `source_type` TINYINT NULL COMMENT '分析来源（取值待产品定）',
  `result` JSON NULL COMMENT '分析结果（JSON）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '分析时间',
  PRIMARY KEY (`id`),
  KEY `idx_pref_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='偏好分析（preference_analysis）';

CREATE TABLE IF NOT EXISTS `rating_detail` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '评分明细行标识',
  `review_id` BIGINT UNSIGNED NOT NULL COMMENT '所属评价',
  `dimension_id` BIGINT UNSIGNED NOT NULL COMMENT '评分维度（FK→review_dimension）',
  `score` DECIMAL(2,1) NOT NULL COMMENT '维度得分 1.0–5.0（全维度统一 5 分制，维度字典无 max_score 列；G-10）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rating_detail` (`review_id`, `dimension_id`),
  KEY `idx_rating_dim` (`dimension_id`),
  CONSTRAINT `ck_rating_score` CHECK (`score` >= 1.0 AND `score` <= 5.0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='评分明细（rating_detail）；维度由 meal_mode 决定（CON-15）';

CREATE TABLE IF NOT EXISTS `recommendation` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '推荐结果标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '推荐归属用户',
  `scene` TINYINT NOT NULL DEFAULT 1 COMMENT '1=首页推荐 2=智能饮食推荐',
  `source_type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=规则 2=热门 3=AI（AI 不可用降级为规则/热门）',
  `rule_id` BIGINT UNSIGNED NULL COMMENT '命中规则（规则生成时填）',
  `reason` VARCHAR(255) NOT NULL COMMENT '说明推荐依据',
  `question` VARCHAR(255) NULL COMMENT '智能饮食推荐的用户提问（B图6）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '推荐时间',
  PRIMARY KEY (`id`),
  KEY `idx_rec_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='推荐结果（recommendation）';

CREATE TABLE IF NOT EXISTS `recommendation_item` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '推荐项标识',
  `recommendation_id` BIGINT UNSIGNED NOT NULL COMMENT '所属推荐结果',
  `biz_type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=点位 2=菜品',
  `biz_id` BIGINT UNSIGNED NOT NULL COMMENT '推荐对象ID',
  `score` DECIMAL(5,2) NULL COMMENT '推荐得分',
  PRIMARY KEY (`id`),
  KEY `idx_rec_item_rec` (`recommendation_id`),
  KEY `idx_rec_item_biz` (`biz_type`, `biz_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='推荐项（recommendation_item）';

CREATE TABLE IF NOT EXISTS `recommendation_rule` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '规则标识',
  `name` VARCHAR(64) NOT NULL COMMENT '规则名',
  `condition_expr` JSON NOT NULL COMMENT '命中条件（结构化 JSON：字段/算子/值，如 忌口∩标签）',
  `action` VARCHAR(32) NULL COMMENT '硬动作：剔除/降级（安全类；可空=纯打分，B 2.0 三段式）',
  `weight` DECIMAL(5,2) NULL COMMENT '软排序权重（偏好类，可负）',
  `enabled` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用',
  `priority` INT NOT NULL DEFAULT 0 COMMENT '执行优先级',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_rec_rule_enabled` (`enabled`, `priority`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='推荐规则（recommendation_rule）；条件+动作+权重三段式（B 2.0）';

CREATE TABLE IF NOT EXISTS `review_appeal` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '申诉标识',
  `review_id` BIGINT UNSIGNED NOT NULL COMMENT '被申诉的评价',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '申诉人（评价作者）',
  `reason` VARCHAR(255) NOT NULL COMMENT '申诉理由',
  `status` TINYINT NOT NULL DEFAULT 0 COMMENT '0=待处理 1=通过 2=驳回',
  `handled_by` BIGINT UNSIGNED NULL COMMENT '处理管理员',
  `handled_at` DATETIME NULL COMMENT '处理时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '申诉时间',
  PRIMARY KEY (`id`),
  KEY `idx_appeal_review` (`review_id`),
  KEY `idx_appeal_status` (`status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='评价申诉（review_appeal）';

CREATE TABLE IF NOT EXISTS `review_dimension_meal_mode` (
  `dimension_id` BIGINT UNSIGNED NOT NULL COMMENT '评分维度',
  `meal_mode` TINYINT NOT NULL COMMENT '1=堂食 2=打包 3=外送',
  PRIMARY KEY (`dimension_id`, `meal_mode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='维度适用就餐方式（review_dimension_meal_mode）';

CREATE TABLE IF NOT EXISTS `review_tag` (
  `review_id` BIGINT UNSIGNED NOT NULL COMMENT '评价',
  `tag_id` BIGINT UNSIGNED NOT NULL COMMENT '标签',
  PRIMARY KEY (`review_id`, `tag_id`),
  KEY `idx_review_tag_tag` (`tag_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='评价标签（review_tag）';

CREATE TABLE IF NOT EXISTS `role` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '角色标识',
  `role_code` VARCHAR(64) NOT NULL COMMENT '角色编码',
  `role_name` VARCHAR(64) NOT NULL COMMENT '角色显示名',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_role_code` (`role_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='角色（role）；RBAC 以 B 方案为准';

CREATE TABLE IF NOT EXISTS `role_permission` (
  `role_id` BIGINT UNSIGNED NOT NULL COMMENT '角色',
  `permission_id` BIGINT UNSIGNED NOT NULL COMMENT '权限',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  PRIMARY KEY (`role_id`, `permission_id`),
  KEY `idx_rp_perm` (`permission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='角色权限（role_permission）';

CREATE TABLE IF NOT EXISTS `scene_category` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '分类标识',
  `name` VARCHAR(64) NOT NULL COMMENT '分类名（食堂/永嘉天地/学生街/其他/外卖）',
  `category_type` TINYINT NULL COMMENT '分类用途标记（取值待产品定，QC-20）',
  `sort` INT NULL COMMENT '列表展示顺序',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_scene_category_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='场地分类（scene_category）';

CREATE TABLE IF NOT EXISTS `search_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '历史标识',
  `user_id` BIGINT UNSIGNED NULL COMMENT '搜索用户（可空=游客不留）',
  `keyword` VARCHAR(64) NOT NULL COMMENT '搜索词',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '搜索时间',
  PRIMARY KEY (`id`),
  KEY `idx_search_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='搜索历史（search_history）';

CREATE TABLE IF NOT EXISTS `station_manager` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '绑定行标识',
  `station_id` BIGINT UNSIGNED NOT NULL COMMENT '档口',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '负责人（店家）',
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否主负责人',
  `granted_by` BIGINT UNSIGNED NULL COMMENT '由谁绑定（管理员）',
  `granted_at` DATETIME NULL COMMENT '绑定时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `deleted_at` DATETIME NULL COMMENT '软删除时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_station_manager` (`station_id`, `user_id`),
  KEY `idx_sm_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='档口负责人绑定（station_manager）；E 审核：一人可多档口；/manager/* 鉴权=查绑定';

CREATE TABLE IF NOT EXISTS `tag` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '标签唯一标识',
  `name` VARCHAR(64) NOT NULL COMMENT '标签名（如 免辣）',
  `type` TINYINT NOT NULL DEFAULT 1 COMMENT '1=忌口 2=食材 3=场景适配',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tag_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='标签（tag）';

CREATE TABLE IF NOT EXISTS `upload_asset` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '资产标识',
  `object_key` VARCHAR(255) NOT NULL COMMENT 'MinIO 对象键',
  `hash_dhash` VARCHAR(64) NOT NULL COMMENT 'dHash 感知哈希',
  `size` INT NOT NULL COMMENT '文件字节数（≤5MB）',
  `mime` VARCHAR(64) NOT NULL COMMENT '文件 MIME 类型',
  `uploader_id` BIGINT UNSIGNED NULL COMMENT '上传用户（可空）',
  `ref_count` INT NOT NULL DEFAULT 0 COMMENT '被引用次数（0可垃圾回收）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_upload_dhash` (`hash_dhash`),
  KEY `idx_upload_uploader` (`uploader_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='上传资产（upload_asset）；dHash 判重＋引用计数垃圾回收';

CREATE TABLE IF NOT EXISTS `user_achievement` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '用户成就行标识',
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '进度归属用户',
  `achievement_id` BIGINT UNSIGNED NOT NULL COMMENT '对应成就定义',
  `progress` INT NOT NULL DEFAULT 0 COMMENT '当前进度值',
  `unlocked` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已解锁（每25%一档为展示层）',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近刷新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_achievement` (`user_id`, `achievement_id`),
  KEY `idx_ua_achievement` (`achievement_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='用户成就（user_achievement）';

CREATE TABLE IF NOT EXISTS `user_group` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '组标识',
  `group_name` VARCHAR(64) NOT NULL COMMENT '组名',
  `parent_id` BIGINT UNSIGNED NULL COMMENT '上级组',
  `data_scope` TINYINT NOT NULL DEFAULT 1 COMMENT '1=仅本人(SELF) 2=组范围(GROUP) 3=全量(ALL)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_group_name` (`group_name`),
  CONSTRAINT `ck_ug_scope` CHECK (`data_scope` IN (1,2,3))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='组（user_group）；RBAC 以 B 方案为准';

CREATE TABLE IF NOT EXISTS `user_group_location` (
  `group_id` BIGINT UNSIGNED NOT NULL COMMENT '组',
  `location_id` BIGINT UNSIGNED NOT NULL COMMENT '被覆盖的点位',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '登记时间',
  PRIMARY KEY (`group_id`, `location_id`),
  KEY `idx_ugl_location` (`location_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='组数据范围覆盖点位（user_group_location）';

CREATE TABLE IF NOT EXISTS `user_group_member` (
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '用户',
  `group_id` BIGINT UNSIGNED NOT NULL COMMENT '组',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (`user_id`, `group_id`),
  KEY `idx_ugm_group` (`group_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='组成员（user_group_member）';

CREATE TABLE IF NOT EXISTS `user_permission` (
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '用户',
  `permission_id` BIGINT UNSIGNED NOT NULL COMMENT '直接授予的权限（个别特例）',
  `scope` TINYINT NOT NULL DEFAULT 1 COMMENT '数据范围 1=仅本人 2=组范围 3=全量（可授权是授权关系属性）',
  `granted_by` BIGINT UNSIGNED NULL COMMENT '授予人；转授时必填，系统自动授予为空',
  `granted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  `grantable` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否可再转授（0=否；仅超级管理员授予时置 1，G-05）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  PRIMARY KEY (`user_id`, `permission_id`),
  CONSTRAINT `ck_up_scope` CHECK (`scope` IN (1,2,3))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='用户直接权限（user_permission）';

CREATE TABLE IF NOT EXISTS `user_role` (
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT '用户',
  `role_id` BIGINT UNSIGNED NOT NULL COMMENT '角色',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '授予时间',
  PRIMARY KEY (`user_id`, `role_id`),
  KEY `idx_user_role_role` (`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='用户角色（user_role）';
