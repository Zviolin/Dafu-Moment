-- 回滚 026：成长任务「探店新星」动作类型恢复为 1（签到）
UPDATE `task` SET `action_type` = 1 WHERE `id` = 7 AND `action_type` = 7;
