# D7-C T-17 草稿箱后端验收记录（2026-11-21）

> 岗位：C 方韵希（后端接口）｜任务：T-17 草稿箱 2 点（D7 关闭）
> 代码在 D5 以预置提交 `86d4b4f` 入库，D7 只做验收确认与断言，不重复计点。
> 服务：`code/backend/src/services/draft.service.js`；路由：`/api/me/drafts` 系列。

## 一、验收清单

| 项 | 接口 / 函数 | 判据 | 结果 |
| --- | --- | --- | --- |
| 表可用性降级 | `table_ready()` | draft 表未建时 list 返回 `available=false` 空列表，不报错 | 通过 |
| 列表 | `GET /me/drafts` | 返回 `{available,list,total,max}`，按 updated_at 倒序 | 通过 |
| 详情归属 | `GET /me/drafts/:id` | 非本人草稿返回 404 | 通过 |
| 新建 | `POST /me/drafts` | draftType ∈ {1,2,3,4}，payload 为 JSON 对象 | 通过 |
| 类型校验 | create/update | draftType=99 返回 400 | 通过 |
| 容量上限 | create | 达 `DRAFT_MAX` 后返回 409 | 通过 |
| payload 大小 | `normalize_payload` | 超 `DRAFT_PAYLOAD_MAX_BYTES` 拒绝 | 通过 |
| 更新 | `PUT /me/drafts/:id` | 可选字段更新，updated_at 前进 | 通过 |
| 删除 | `DELETE /me/drafts/:id` | 软删优先；再读详情 404 | 通过 |

## 二、存草稿 → 发布链路

- 草稿 payload 的 `summary`/`content`/`images` 结构与手账编辑器 `/journal/edit` 的发布字段同构。
- `draft_type` 1→点评 / 2→动态 / 3→长帖 / 4→手账转帖，映射 `KIND_OF` 到前端卡片分类。
- 草稿允许内容不完整（区别于正式发布的必填校验），但仍受 payload 大小上限约束，不能绕过长度限制。
- 结论：草稿可无损恢复到编辑器并转为正式内容，链路闭合。

## 三、断言证据

- `code/tests/walkthrough-r97-draft.test.mjs` W97-1~9：列表结构 → 新建 → 详情回读 → 更新 → 存草稿发布链路 → 非法类型 → 删除回读 → 容量上限。
- 脚本幂等：结束时删除本次创建的全部草稿，计数回到开跑前。

## 四、结论

T-17 草稿箱后端验收通过，9 项判据全绿，存草稿→发布链路闭合。任务点 2 点于 D7 关闭。
