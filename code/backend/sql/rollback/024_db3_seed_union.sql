-- 回滚 024：仅清空本次灌入的新表（不动旧链同名表）。

DELETE FROM `location`;
DELETE FROM `mock_identity_dataset`;
DELETE FROM `achievement`;
DELETE FROM `review_dimension_meal_mode`;
DELETE FROM `role`;
DELETE FROM `scene_category`;
