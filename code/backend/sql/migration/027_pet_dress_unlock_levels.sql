-- 027：装扮解锁等级下沉到数据库（与前端 DRESS_UNLOCK_LEVEL 8 档一致）
-- 背景：此前只有前端 pet-dress-unlock.js 做等级锁定，pet_dress.min_level 除 d9 外全为 1，
--       直接调 POST /api/me/pet/dress 可越级购买。把解锁等级写进 min_level 后后端校验生效。
-- 档位：Lv.1 / Lv.2 / Lv.3 / Lv.4 / Lv.5 / Lv.6 / Lv.7 / Lv.10
-- 幂等：按 id 直接覆盖为目标档位，可重复执行。
UPDATE `pet_dress` SET `min_level` = 1 WHERE `id` IN ('d2','d3','d5','d8','d23','d28','d29','d36');
UPDATE `pet_dress` SET `min_level` = 2 WHERE `id` IN ('d10','d11','d12','d25','d26');
UPDATE `pet_dress` SET `min_level` = 3 WHERE `id` IN ('d1','d4','d27','d34','d35');
UPDATE `pet_dress` SET `min_level` = 4 WHERE `id` IN ('d6','d13','d15','d33','d38');
UPDATE `pet_dress` SET `min_level` = 5 WHERE `id` IN ('d14','d16','d17','d18','d37');
UPDATE `pet_dress` SET `min_level` = 6 WHERE `id` IN ('d7','d19','d30');
UPDATE `pet_dress` SET `min_level` = 7 WHERE `id` IN ('d9','d31','d32');
UPDATE `pet_dress` SET `min_level` = 10 WHERE `id` IN ('d20','d21','d22','d24');
