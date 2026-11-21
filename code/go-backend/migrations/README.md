# 数据库迁移

Go 后端与 Node 版**共用同一套数据库**，因此不在这里复制 DDL —— 唯一真相源仍是
[`../../backend/sql/`](../../backend/sql/)（手写 SQL）。本目录只记录对齐关系与执行顺序。

## 执行顺序（新库）

1. `backend/sql/init.sql` —— legacy 链路 35 表（建库 `dafu`，compose 的 mysql initdb 已挂载）
2. 增量迁移（已有旧库时按序执行）：
   - `migration/006_task_pet_social.sql`
   - `migration/007_canteen_business_hours.sql`
   - `migration/008_fzu_account.sql`
   - `migration/009_fix_mojibake.sql`
3. 3.0 链路（可选，78 表）：`db3_00_create_tables.sql` → `db3_01_add_foreign_keys.sql`
   → `db3_02/03/06`（建库 `dafu_shike`）

## Go 版可降级依赖的可选表

以下表 / 列缺失时 Go 版按 Node 同口径降级（不报错、返回缺省值或空列表）：

| 表 / 列 | 降级行为 |
|--|--|
| `privacy_setting` | 隐私设置返回缺省值，`available=false` |
| `post` / `post_comment` | 社区功能按空数据返回 |
| `check_in`、`favorite`、`journal`、`taste_profile`、`ai_conversation`、`notification` | 对应列表返回空；个人数据导出/删除按范围跳过 |
| `banned_word` | DFA 词库为空，机审放行 |
| `review_dimension` | 维度校验报「未配置评分维度」 |
| `filter_group` / `filter_option` / `filter_preset` | 走内置默认分组 / 关键词 / 档位兜底 |

## 回滚

回滚脚本与增量脚本同名放在 `backend/sql/rollback/`，执行顺序与上表相反。