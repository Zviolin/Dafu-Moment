-- 025 门店实拍封面接入（幂等）
-- 18 个此前用预设占位图的点位改用 assets/store-images 的实拍图；
-- 镜像内置对象键 store/202610/<sha256前16>.<ext>，后端启动时自愈上传到 MinIO。
-- 仅当当前封面仍是预设/空值时才更新，避免覆盖后台已手动改过的封面。

UPDATE canteen SET cover_object_key = 'store/202610/215ef5931e8d2134.jpg' WHERE name = '玫瑰园食惠餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/06dc98aa307fb0d2.jpg' WHERE name = '丁香园品膳餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/25dd881cab524cf1.jpg' WHERE name = '桃李园餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/103c5ae4e7a31d41.jpg' WHERE name = '佳客来西餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/5ee1263a8a1b93a7.jpg' WHERE name = '海棠园京元餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/ad247033760b867d.jpg' WHERE name = '丹桂园朝阳餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/9d54e4ce5a82b206.jpg' WHERE name = '茉莉园聚誉餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/946edc76d1841fb4.jpg' WHERE name = '百合园立品餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/977cfa512853cffa.jpg' WHERE name = '紫竹园到口餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/7cf8b8b142167c91.jpg' WHERE name = '紫荆园捷祥餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/2f1645cf3ce1415d.png' WHERE name = '牡丹园清谷餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/7aa82e6494671113.jpg' WHERE name = '芙蓉园兴安餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/ccaa925aae6fbe5a.jpg' WHERE name = '十里后院·快递夜市' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/4af6f7e4e03f83db.jpg' WHERE name = '卤百味' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/bd836cf81552b065.png' WHERE name = '福州麦当劳国宾大道DT餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/d54c4dc502bd1e7c.jpg' WHERE name = '福州麦当劳上街镇国宾大道餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/922715bd5220ff34.png' WHERE name = '福州麦当劳闽侯上街国宾大道(梅园酒店)餐厅' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'store/202610/37cdf04d03b62899.jpg' WHERE name = 'KEFI来乐食堂' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/e801c3913a0e517f.jpg' WHERE name = '盛茂源东北饺子馆（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/0732abd22bd8f551.jpg' WHERE name = '陈记片皮鸭（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/2a7f9c3ca4df9d2f.jpg' WHERE name = '临榆炸鸡腿（学生街店）（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/68dfc156f2d2af03.jpg' WHERE name = '刘记肉夹馍（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/5c3b605d9399d2c5.jpg' WHERE name = '可可烘焙（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/7e49d407bb7b30f3.jpg' WHERE name = '莆田卤面·天九湾炝肉·山里炝粉（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/7f27576d596668c0.jpg' WHERE name = '有饭料理店（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');
UPDATE canteen SET cover_object_key = 'cover/202610/fffce9e2a9f70f8c.jpg' WHERE name = '桥头排骨（外卖）' AND (cover_object_key IS NULL OR cover_object_key = '' OR cover_object_key LIKE 'preset:%');



-- 修正"不同门店共用同一张封面"的错配（各店改用自己档口下另一道菜的真实图）
UPDATE station SET cover_object_key = 'cover/202610/72065e63b1037b76.jpg' WHERE name = '唐小厨东北菜';
UPDATE canteen SET cover_object_key = 'cover/202610/72065e63b1037b76.jpg' WHERE name = '唐小厨东北菜';
UPDATE station SET cover_object_key = 'cover/202610/64f6384a4ccd29fe.jpg' WHERE name = '川册·川味小馆';
UPDATE canteen SET cover_object_key = 'cover/202610/64f6384a4ccd29fe.jpg' WHERE name = '川册·川味小馆';
UPDATE station SET cover_object_key = 'cover/202610/d7847f19243d0a77.jpg' WHERE name = '依云煎包店';
UPDATE canteen SET cover_object_key = 'cover/202610/d7847f19243d0a77.jpg' WHERE name = '依云煎包店';

-- 清理评论配图里的占位键（150 条 preset:rice）：评论图应为真实上传对象，
-- 保留占位键会拼出 /img/preset:xxx 导致 404 裂图
DELETE FROM review_image WHERE object_key LIKE 'preset:%';
