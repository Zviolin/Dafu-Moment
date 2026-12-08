# D6 回归验收结论与证据总包索引（2026-11-20）

- 验收人：H 王一帆（验收 / 证据）
- 验收对象：`feat/beta-d6` 封版候选（`v1.0-alpha`）
- 依据：封版评审 `d6-release-review.md`、回归报告 `code/tests/report/d6-regression-report.md`、P0-5 检查单与离线包回验记录
- 证据边界：截图、录屏、问卷/访谈原始记录、燃尽图**不进代码仓**，统一归 `10-课程/软件工程实践/20-素材/D6/`；代码仓只留结论与索引

## 一、回归验收结论

| 项 | 结论 | 依据 |
|---|---|---|
| 用例执行 | 十轮 106 条 + 38 条走查共 144 条全部执行 | `code/tests/report/d6-regression-report.md` |
| 通过情况 | 最终 140 通过 / 4 未通过，未通过项归属 2 个遗留缺陷 | 同名 `.json`（`total_cases=144`、`passed=140`、`failed=4`） |
| T-18 社区评论（单层） | 通过，AC20 断言全绿 | `code/tests/walkthrough-r96-community-comment.test.mjs` |
| T-14 关注关系 | 通过，关注/取关/幂等/404/复活全链路正常 | `code/tests/walkthrough-r95-follow.test.mjs` |
| T-16 数据导出与删除 | 通过，导出可读、删除后回读为空 | 回归报告 §2.3 + `d6-offline-bundle-verify.md` |
| P0-5 发布检查 | 8 项双签通过，离线包 `docker load` 六容器回验通过 | `p0-5-release-checklist.md` |
| AC 7 条 | 全部收口（含 AC19、AC20） | 封版评审 §一、§二 |
| 封版判定 | **同意封版**，21:30 代码冻结 | `d6-release-review.md` §五、§七 |

遗留 2 项如实登记，不阻塞封版与演示：地图页 POI 详情返回后筛选状态偶发丢失、弱网下评论分页偶发重复一条（详见回归报告 §四）。

## 二、证据总包索引

总包根目录：`10-课程/软件工程实践/20-素材/D6/`

| 分组 | 目录 | 内容 | 对应结论 |
|---|---|---|---|
| T-18 社区评论 | `T-18-社区评论/` | 单层评论列表、回复挂根、删除后计数回落截图；AC20 断言运行输出 | 评审 §二 / 回归 §2.3 |
| T-14 关注关系 | `T-14-关注关系/` | 关注按钮态、重复关注不重复计数、取关/404、主页可见性开关截图 | 评审 §二 |
| T-16 数据导出与删除 | `T-16-导出与删除/` | 导出 JSON 文件、删除二次确认、删除后回读空态截图 | 评审 §二 |
| P0-5 发布检查 | `P0-5-发布检查/` | 8 项检查单双签页、`sha256sum -c`、`docker load`、六容器 `docker compose ps`、`/api/health` 截图 | 检查单 / 离线包回验 |
| 回归测试 | `回归/` | 十轮执行日志、38 条走查输出、12 个缺陷单与修复前后对比 | 回归报告 |
| 素材采集 | `素材/` | 主链路 12 张截图 + 3 段 gif（F 岗采集，D7 归档移交） | 博客 / 答辩 PPT |
| PM 与燃尽图 | `PM/` | D6 燃尽图、任务总量变化表、PM 报告 D6 | 评审 §一 / 博客 §二 |

## 三、仓内可追溯文件

| 文件 | 用途 |
|---|---|
| `code/docs/release/d6-release-review.md` | 封版评审结论、9 点关账、冻结与遗留风险、8 人签字 |
| `code/docs/release/p0-5-release-checklist.md` | P0-5 八项检查内容、责任人、A/B 双签 |
| `code/docs/release/d6-offline-bundle-verify.md` | 离线包 SHA256、`docker load` 六镜像、tag 对齐、六容器健康回验 |
| `code/tests/report/d6-regression-report.md` / `.json` | 144 条用例执行明细、缺陷分布、已知问题 |
| `code/tests/walkthrough-r95-follow.test.mjs` | T-14 关注与取关断言 |
| `code/tests/walkthrough-r96-community-comment.test.mjs` | T-18 单层评论与 AC20 断言 |

## 四、验收声明

- 证据按 AC 与任务编号分目录归档，文件名可检索，现场可逐条回放。
- 仓内文件与素材目录一一对应，未将截图、录屏等二进制证据签入代码仓。
- 遗留缺陷与已知问题未做任何隐瞒，D7 收尾时按缺陷单跟进，不新开功能范围。
