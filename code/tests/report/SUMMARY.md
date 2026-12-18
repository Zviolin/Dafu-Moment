# 大福食刻 · 自动化测试报告（SUMMARY）

- 生成时间：2026/12/18 14:58:33（Asia/Shanghai）
- 被测环境：http://localhost:8095（Docker Compose 六容器：mysql / redis / minio / matting / backend(Go) / frontend）
- 结论：**共 576 条用例，通过 576，失败 0，跳过 0**

## 一、分层结果

| 层 | 套件 | 通过 | 失败 | 跳过 | 耗时 |
|--|--|--:|--:|--:|--:|
| 单元 | Go 后端单元测试（go test） | 111 | 0 | 0 | 2.8s |
| 单元 | Node 回退版单元测试（node --test） | 27 | 0 | 0 | 0.1s |
| 单元 | 前端纯工具单元测试（vitest） | 63 | 0 | 0 | 1.2s |
| API | 接口异常路径与安全（负向集成） | 46 | 0 | 0 | 16.9s |
| API | 并发 / 幂等 / 余额一致性 | 12 | 0 | 0 | 18.5s |
| UI | Playwright UI 冒烟（桌面 + 移动 + 平板） | 10 | 0 | 0 | 28.6s |
| API | 全量接口冒烟（full-smoke，125 项） | 125 | 0 | 0 | — |
| API | 业务闭环集成（api-integration） | 37 | 0 | 0 | — |
| UI | 端到端验收（e2e-verify，三视口） | 11 | 0 | 0 | — |
| 验收 | 十轮全量验收（rounds-10） | 107 | 0 | 0 | — |
| UI | 合并页/我的页定点回归（verify-consolidation） | 27 | 0 | 0 | — |
| **合计** | | **576** | **0** | **0** | |

## 二、失败清单

无失败用例。

## 三、本次测试发现并修复的缺陷

| # | 缺陷 | 位置 | 影响 | 修复 | 回归用例 |
|--|--|--|--|--|--|
| 1 | 已拥有装扮再次切换报 409 | go-backend/internal/service/pet.go · WearDress | 已购买装扮无法再次穿戴（rounds-10 R5-10 失败），用户只能一直穿同一件或报错 | ownedID 改为 string 扫描 | rounds-10 R5-10 |
| 2 | 并发喂食出现 50001（InnoDB 死锁） | go-backend/internal/service/pet.go · Feed | 同一账号并发喂食约 70% 请求 500，体验与稳定性问题 | 宠物行懒创建移到事务外 | concurrency CONC-005 |
| 3 | 并发领取任务金币超发 | go-backend/internal/service/task.go · ClaimTask | 12 并发领取同一每日任务有 3~6 次成功，金币被重复发放（余额 10→20/30），破坏经济系统 | 事务内先 SELECT ... FROM user FOR UPDATE 串行化，事务内已领取直接 409 | concurrency CONC-002 |
| 4 | 并发点赞评价出现 50001 且计数失真 | go-backend/internal/service/review.go · ToggleLike | 并发点赞约一半 500；like_count 与 review_like 真实行数不一致 | 事务 + review 行 FOR UPDATE，like_count 以 review_like 真实计数回写 | concurrency CONC-006 |
| 5 | 并发点赞动态出现 409 与计数失真 | go-backend/internal/service/post.go · ToggleLike | 并发点赞出现 409 重复操作，like_count 可能失真 | 事务 + post / post_like 行锁，like_count 以 post_like 真实计数回写 | concurrency CONC-007 |

## 四、覆盖率说明（诚实边界）

- 单元层：Go 纯函数/工具包（response / dfa / imagehash / secretbox / config / model / handler helper / service 纯函数）；前端 utils（format / filter-groups / pet-face / storage / asset-base / page-cache）；Node 回退版 27 条基线。
- 接口层：全量冒烟 125 条（含临时账号清理自检）、业务闭环 37 条；负向 46 条（401/403/404/409/422 + SQL 注入 / XSS / 上传校验 / 敏感信息泄露 + 福大 SSO/负责人/管理端写操作/平台模型，202 条路由全部被覆盖）、并发 12 条（12 并发：签到/领任务/打卡/点评/喂食/点赞/收藏/关注/评论/分组）；正向由 full-smoke 125 + api-integration 37 覆盖。
- UI 层：Playwright 10 条主流程（首页/真实登录/搜索/地图/详情/社区/我的+宠物+AI/管理后台/移动 390/平板 768），失败自动截图 + trace。
- 未覆盖：真实 LLM 供应商调用（无 Key，走降级规则验证）；安卓真机原生壳（模拟原生桥验证）；AI 图片抠图质量（仅接口连通）。
