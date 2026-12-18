# 测试发现的缺陷（bugs-found）

> 本次自动化测试体系建设过程中暴露并由测试验证的真实缺陷。每条都有：现象 → 根因 → 修复 → 回归用例。
> 对应机器可读版本：`report/bugs-found.json`（`report.mjs` 生成 HTML 时读取）。

## Bug #1 · 已拥有装扮再次切换报 409（Go 后端）

- **位置**：`code/go-backend/internal/service/pet.go` → `PetService.WearDress`
- **现象**：购买并穿戴装扮 `d2` 成功后，再次 `POST /api/me/pet/dress {"dress_id":"d2"}` 返回 `409/40402 重复操作：该记录已存在`；期望「已拥有 → 直接切换，不再扣费」返回 200。rounds-10 的 R5-10 因此失败。
- **根因**：`user_dress.dress_id` 列是 `VARCHAR(16)`（值如 `d1`~`d38`），Go 代码却用 `var ownedID int64; ...Scan(&ownedID)` 扫描；`Scan` 返回错误被当成「未拥有」，于是走购买分支再次 `INSERT INTO user_dress` 撞主键。Node 版用 `rows.length > 0` 判断没有这个问题。
- **修复**：`ownedID` 改为 `string`。
- **回归**：`rounds-10` R5-10（已拥有装扮再次切换不再扣费）；`api-negative` 不覆盖此路径，但 `concurrency` 的宠物用例验证了装扮/喂食余额逻辑不受影响。

## Bug #2 · 并发喂食出现 50001（InnoDB 死锁）

- **位置**：`code/go-backend/internal/service/pet.go` → `PetService.Feed`
- **现象**：同一账号 12 并发 `POST /api/me/pet/feed`，出现 8~9 个 `500/50001 服务器开小差了`；`SHOW ENGINE INNODB STATUS` 显示 `SELECT props, exp, feed_total FROM pet WHERE user_id = ? FOR UPDATE` 在等锁，持有的是同一行的 S 锁。
- **根因**：事务内先 `INSERT IGNORE INTO pet (user_id) VALUES (?)`（已存在行时取共享锁），随后 `SELECT ... FOR UPDATE` 需要排他锁——两个并发事务各持 S 锁互等升级，死锁后被 InnoDB 回滚抛错。
- **修复**：宠物行懒创建移到事务外（自动提交 `INSERT IGNORE`），事务内只做 `FOR UPDATE`。
- **回归**：`concurrency.test.mjs` → `CONC-005`（并发喂食：0 个 5xx、成功数 = 可用资源数、余额不为负、feed_record 行数一致）。

## Bug #3 · 并发领取任务金币超发

- **位置**：`code/go-backend/internal/service/task.go` → `TaskService.ClaimTask`
- **现象**：同一账号 12 并发 `POST /api/tasks/1/claim`，出现 3~6 个 200 成功，`coin_transaction` 写入多条奖励流水，金币余额从 10 变成 20/30 不等。
- **根因**：领取前的「是否已领取」预检在事务外；多个请求同时通过预检后进入各自事务，`SELECT balance_after ... FOR UPDATE` 在没有余额行时锁不住（`coin_transaction` 空表），`task_claim` 唯一键只拦住其中一部分，且 `hasClaim` 分支还会把已有行再次 UPDATE 成 status=2 并再插一条金币流水。
- **修复**：事务开始后先 `SELECT id FROM user WHERE id = ? FOR UPDATE` 把同一用户的领取串行化；事务内查到 `status = 2` 直接 409。
- **回归**：`CONC-002`（并发领取同一每日任务：恰好 1 次成功、金币只加一次、task_claim 1 行、金币流水 1 行）。

## Bug #4 · 并发点赞评价出现 50001 且计数失真

- **位置**：`code/go-backend/internal/service/review.go` → `ReviewService.ToggleLike`
- **现象**：同一账号 12 并发 `POST /api/reviews/1/like`，约一半请求 `500/50001`，`review.like_count` 与 `review_like` 真实行数不一致（如 like_count=1 而表里 0 行）。
- **根因**：无事务、无行锁：并发下 `INSERT IGNORE` 与 `DELETE` 交错，`like_count = like_count ± 1` 的读改写互相覆盖；`INSERT IGNORE` 与后续 `DELETE` 的间隙还会触发死锁/唯一键冲突。
- **修复**：改为事务 + `SELECT ... FROM review WHERE id = ? FOR UPDATE` 串行化同一评价的点赞；点赞关系写入/删除后以 `SELECT COUNT(*) FROM review_like` 真实计数回写 `like_count`；通知在提交后发送。
- **回归**：`CONC-006`（并发点赞同评价：0 个 5xx、12 次 toggle 均 200、`like_count` = `review_like` 真实行数、奇偶性正确）。

## Bug #5 · 并发点赞动态出现 409 与计数失真

- **位置**：`code/go-backend/internal/service/post.go` → `PostService.ToggleLike`
- **现象**：同一账号 12 并发 `POST /api/posts/:id/like`，出现多个 `409/40402 重复操作`，且 `post.like_count` 可能与 `post_like` 行数不一致。
- **根因**：先 `SELECT` 判断是否存在、再 `INSERT`/`DELETE`，无锁；并发下两个请求都判「不存在」并同时 INSERT，主键冲突冒泡成 409；计数在事务外回写。
- **修复**：事务 + `SELECT ... FROM post ... FOR UPDATE` + `post_like ... FOR UPDATE`；`like_count` 以 `post_like` 真实计数回写；通知提交后发送。
- **回归**：`CONC-007`（并发点赞同动态：0 个 409/5xx、`post.like_count` = `post_like` 真实行数）。

## 非缺陷的测试口径修正（记录备查）

| 现象 | 结论 |
|--|--|
| rounds-10 报「表数量 期望 37 实际 88」 | 断言基线过期：`init.sql` 已是 88 表（旧链 44 + db3 独有 44），更新 `BASE_DATA.tables = 88` |
| rounds-10 报 `map-view.vue` / `vendor-apply-view.vue` 不存在 | 页面已合并：地图并入 `search-view.vue`（`/map` 重定向 `/search`），档口入驻并入 `contribute-view.vue`（`?type=vendor`）；迁移断言到新文件与新符号 |
| rounds-10 R5-04「打卡后道具 ≥1」失败 | 口径差异：Go 版喂食道具由「每日签到 `/signin`」发放，打卡不直接发道具；用例改为先签到 |
| rounds-10 R9-07「移动端搜索页顶栏应隐藏」失败 | 实现改为 `v-if` 不渲染顶栏（`topbar_display=null`）而非 `display:none`；断言放宽为 `none || null` |
| rounds-10 R10-02「缺少热门档口 / .rank-grid」失败 | 首页改版：菜品/榜单两个 tab；榜单维度为 人气/口碑/点赞 × 日/周/月/总；按新 DOM 重写（切「榜单」→「总」周期） |
| rounds-10 R2-00 seed 失败 | Go 后端镜像不含 Node 种子脚本；改为在 `dafu-seed:v1.0-alpha` 镜像里连 `dafu_default` 网络执行 |
| 新套件出现 429 | 负向用例反复打 register/login/review 触发固定窗口限流；测试前用 `reset_rate_limit()` 清理 `rl:*` 计数（同 rounds-10 的 FLUSHALL 思路，只清限流键） |
