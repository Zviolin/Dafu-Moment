-- 回滚 027：装扮解锁等级恢复为上一版（除皇冠 d9=7 外均为 1）
UPDATE `pet_dress` SET `min_level` = 1 WHERE `id` <> 'd9';
UPDATE `pet_dress` SET `min_level` = 7 WHERE `id` = 'd9';
