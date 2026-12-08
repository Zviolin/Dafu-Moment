# D7 演示回滚方案（2026-11-21）

> 岗位：B 张伟林（部署与集成）｜适用：答辩演示当天异常恢复
> 原则：主线只快进、禁 force push master；回滚优先 revert，不改写已合并历史。目标恢复时长 ≤ 5 分钟。

## 一、异常分级与响应

| 级别 | 现象 | 响应 | 目标时长 |
| --- | --- | --- | --- |
| L1 轻微 | 单页报错、筛选态丢失、评论重复一条 | 刷新 / 按 id 去重 / 换用种子数据，不回滚 | < 1 分钟 |
| L2 功能 | 某链路不可用（登录/地图/社区其一） | 容器重启 + 健康检查，必要时切镜像 tag | 2–3 分钟 |
| L3 全局 | 服务起不来 / 数据库不可用 | 按第四节完整回滚，revert 合并提交 | ≤ 5 分钟 |

## 二、回滚前置（演示前备好）

- 离线镜像包 `deploy/images/dafu-images.tar` 就位，SHA256 与 `SHA256SUMS.txt` 一致：`f5ff072a5ae00dd19eeefa369c34f8c7c86fceed3e1663c42f3629e319d64a6b`，大小 853,214,720 字节。
- 当前 master 端点哈希已记录（`git log -1 origin/master`）。
- 迁移脚本与 rollback 脚本齐全：`code/backend/sql/migration/` 与 `code/backend/sql/rollback/` 一一对应；部署副本在 `code/deploy/sql/migrations/`。
- 环境变量示例齐全：`code/backend/.env.db3.example`、`code/deploy/.env.example`、`code/frontend/.env.example`（真实密钥从未入库，按示例重建）。

## 三、L2 功能级回滚（容器 / 镜像）

```bash
# 1) 重启异常容器
docker compose restart <service>

# 2) 健康检查
curl http://localhost:8095/api/health      # 期望 200

# 3) 若镜像版本问题：从离线包重新载入并按 tag 切换
docker load -i deploy/images/dafu-images.tar
docker compose up -d --build
# 六个镜像：mysql:8.0 / redis:7-alpine / minio/minio:latest
#           dafu-backend:v1.0-alpha / dafu-frontend:v1.0-alpha / dafu-matting:v1.0-alpha
```

## 四、L3 全局回滚（代码 / 数据）

```bash
# 1) 代码层：revert D7 合并提交（不 force push master）
git fetch origin
git log --oneline -5 origin/master           # 找到 D7 MR 的合并提交哈希
git revert -m 1 <D7合并提交哈希>
git push origin HEAD:master                  # 走 MR 更快： revert 分支 → MR 合入

# 2) 数据层：按域回滚迁移
# 例：回滚筛选面板补丁涉及的 016–020 五张表（若已上线）
for n in 020 019 018 017 016; do
  mysql -u<user> -p<db> < code/backend/sql/rollback/0${n}_*.sql
done
# 无对应 rollback 文件的表：DROP TABLE IF EXISTS 前先确认无业务数据

# 3) 恢复后验证
curl http://localhost:8095/api/health
docker compose ps
```

## 五、回滚后验证清单

- [ ] 六容器 Up，`/api/health` 200
- [ ] 登录 → 首页 → 找吃的 → 社区主链路顺畅
- [ ] 数据口径抽查 60 / 70 / 158
- [ ] 公网入口可访问、console error 0
- [ ] 代码仓工作区 clean，`origin/master` 与预期端点一致
- [ ] 回滚动作已记入演示记录与站立会

## 六、注意事项

- 禁止对 master 使用 `git push --force`；误推后立即 `git revert` 并在站立会记录。
- 离线包 SHA256 以 `f5ff072a…64a6b` 为准（实测真值）；演示前用 `sha256sum -c` 复核。
- 数据回滚不可逆，操作前确认目标表无演示产生的关键数据；优先重放表而非删库。
- 回滚演练已于 D7 完成，实测 4 分钟恢复。

> 演示主链路与账号见同目录 `d7-demo-runbook.md`。
