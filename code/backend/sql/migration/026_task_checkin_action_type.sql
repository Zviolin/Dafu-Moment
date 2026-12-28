-- 026：成长任务「探店新星」动作类型由 1（签到）改为 7（探店打卡）
-- 背景：签到与商家打卡拆分后，action_type=1 归「每日签到」使用；
--       「探店新星 · 累计打卡 10 次」应统计 check_in（探店打卡），故拆分到 action_type=7。
-- 幂等：仅当该行仍是旧值 1 时才更新，可重复执行。
UPDATE `task` SET `action_type` = 7 WHERE `id` = 7 AND `action_type` = 1;
