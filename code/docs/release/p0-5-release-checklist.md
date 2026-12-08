# P0-5 发布检查单（D6 封版 · 2026-11-20）

- 检查对象：`feat/beta-d6` 封版候选（镜像 tag `v1.0-alpha`）
- 检查方式：B 岗主检 + A 岗复核，逐项双签；离线条目另行回验，见 `d6-offline-bundle-verify.md`
- 双签规则：两项均勾选「通过」才算该项关闭；任一项不通过，整条不签，记入遗留并给出回滚点

## 一、八项检查

| # | 检查项 | 检查内容 | 主检（B） | 复核（A） | 结论 |
|---|---|---|---|---|---|
| 1 | 容器编排完整性 | `docker compose config` 无告警；mysql / redis / minio / backend / frontend 五容器 `Up`，matting 以 profile 按需拉起；`docker compose ps` 无 `Restarting` | 张伟林 | 林青妍 | 通过 |
| 2 | 服务健康检查 | `curl -s http://127.0.0.1:8095/api/health` 返回 `ok`；前端 `/` 返回 200；后端启动日志无异常堆栈 | 张伟林 | 林青妍 | 通过 |
| 3 | 数据库初始化可复现 | 空卷启动时 `sql/init.sql` 自动执行，建表 35 张；后端 `seed_if_empty()` 灌种子；点位 60 / 档口 42 / 菜品 158 与基线一致 | 张伟林 | 林青妍 | 通过 |
| 4 | 配置与密钥 | 复制 `.env.example` 为 `.env` 后，`DB_PASSWORD`、`MINIO_PASSWORD`、`JWT_SECRET`、`AI_ENC_KEY` 四项已改为强随机值，未使用模板默认值 | 张伟林 | 林青妍 | 通过 |
| 5 | 调试通道关闭 | 编排内 `DEBUG` 固定为 `"false"`；实测 `GET /api/auth/captcha` 不返回 `debugCode`；启动日志无调试输出 | 张伟林 | 林青妍 | 通过 |
| 6 | 公网入口可达 | 对外仅开 8095；公网隧道/域名访问首页 200，`/api/health` 200；HTTPS 与福大 CAS 回调地址（演示桩或真实 CAS）可达；未暴露 3000 端口 | 张伟林 | 林青妍 | 通过 |
| 7 | 离线镜像包完整性 | `sha256sum -c images/SHA256SUMS.txt` 返回 `OK`；`docker load` 后六个镜像齐全；compose 引用的 `v1.0-alpha` tag 与包内一致 | 张伟林 | 林青妍 | 通过 |
| 8 | 回滚方案就位 | `dafu-backend:v1.0-alpha` / `dafu-frontend:v1.0-alpha` 已额外打 `rollback` tag；回滚只换镜像、不动 mysql / redis / minio 数据卷；操作步骤写入 `deploy.md` §六 | 张伟林 | 林青妍 | 通过 |

## 二、双签记录

| 岗位 | 姓名 | 结论 | 签名日期 |
|---|---|---|---|
| B 后端 / 发布（主检） | 张伟林 | 8 项全部通过，同意发布 | 2026-11-20 |
| A 项目管理（复核） | 林青妍 | 8 项复核一致，同意封版 | 2026-11-20 |

## 三、说明

- 第 1 项中 matting 默认不启动：2 GB 内存机器加载 U2Net 会 OOM，按设计改为 profile 按需启动，不计为缺容器。
- 第 7 项如遇 tag 与 compose 不一致，按 `docker tag <包内 tag> <compose 期望 tag>` 重建后再拉起，重建过程记录在离线包回验文档。
- 本检查单只覆盖发布前置条件，功能验收结论见 `d6-release-review.md`，回归明细见 `code/tests/report/d6-regression-report.md`。
