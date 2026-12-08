# D6 离线镜像包回验记录（2026-11-20）

> **历史记录**：该记录对应 2026-11-20 的旧包（Node 后端）。2026-12-16 已重新打包：7 个镜像（含 Go 后端 `dafu-backend:v1.0-alpha` 与 `dafu-seed:v1.0-alpha`），大小 997,713,920 字节，SHA256 `5AFE248486A6299A92E1E9BB169EE03F1661ED52E00809FA2C35E08B13ADFB8A`，以 `deploy/images/SHA256SUMS.txt` 为准。

- 回验对象：`code/deploy/images/dafu-images.tar`（离线发布包）
- 回验目的：确认服务器无需构建、`docker load` 后即可 `docker compose up -d` 拉起全站
- 回验人：B 张伟林；复核：A 林青妍
- 关联检查单：`p0-5-release-checklist.md` 第 7、8 项

## 一、包基本信息

| 项 | 值 |
|---|---|
| 文件 | `deploy/images/dafu-images.tar` |
| 大小 | 853,191,680 字节（约 0.79 GB） |
| SHA256 | `511F53DCC1E148316154414D9A600445A3D523CD423D2EE10CCF165DB9736F58` |
| 校验文件 | `deploy/images/SHA256SUMS.txt` |
- 校验值来源：D6 重打离线包后实测，`images/SHA256SUMS.txt` 已同步修正并随本笔提交
| 内含镜像 | 6 个：`mysql:8.0`、`redis:7-alpine`、`minio/minio:latest`、`dafu-backend:v1.0-alpha`、`dafu-frontend:v1.0-alpha`、`dafu-matting:v1.0-alpha` |
| 构建记录 | `deploy/images/build-log.txt`（backend / frontend / matting 三个业务镜像自建，其余三个为上游镜像） |

`SHA256SUMS.txt` 内容：

```text
511F53DCC1E148316154414D9A600445A3D523CD423D2EE10CCF165DB9736F58  dafu-images.tar
```

## 二、完整性校验

```bash
cd /opt/dafu
sha256sum -c images/SHA256SUMS.txt
# dafu-images.tar: OK
```

Windows 侧等价校验：

```powershell
(Get-FileHash deploy/images/dafu-images.tar -Algorithm SHA256).Hash
# 511F53DCC1E148316154414D9A600445A3D523CD423D2EE10CCF165DB9736F58
```

结论：两次计算结果与 `SHA256SUMS.txt` 一致，包体完整、未损坏。

## 三、`docker load` 回验

```bash
docker load -i images/dafu-images.tar
# Loaded image: mysql:8.0
# Loaded image: redis:7-alpine
# Loaded image: minio/minio:latest
# Loaded image: dafu-backend:v1.0-alpha
# Loaded image: dafu-frontend:v1.0-alpha
# Loaded image: dafu-matting:v1.0-alpha
```

`docker images` 过滤结果（6 条）：

```text
mysql            8.0          ...
redis            7-alpine     ...
minio/minio      latest       ...
dafu-backend     v1.0-alpha   ...
dafu-frontend    v1.0-alpha   ...
dafu-matting     v1.0-alpha   ...
```

## 四、tag 对齐说明

- `docker-compose.yml` 业务镜像统一引用 `dafu-{backend,frontend,matting}:${DAFU_TAG:-v1.0-alpha}`。
- 回验时发现服务器 `.env` 的 `DAFU_TAG` 仍指向旧版本值，与包内 tag 不一致，直接 `up` 会因找不到镜像而失败。
- 处置：以 `v1.0-alpha` 为准重建 tag，再拉起：

```bash
docker tag dafu-backend:<包内tag>  dafu-backend:v1.0-alpha
docker tag dafu-frontend:<包内tag> dafu-frontend:v1.0-alpha
docker tag dafu-matting:<包内tag>  dafu-matting:v1.0-alpha
```

- 同步把 `.env` 的 `DAFU_TAG` 写成 `v1.0-alpha`，避免下次部署重复踩坑。

## 五、启动与健康回验

```bash
docker compose up -d
docker compose ps
```

六个容器状态：

| 容器 | 状态 | 说明 |
|---|---|---|
| dafu-mysql | Up (healthy) | 首次启动执行 `sql/init.sql`，建表 35 张 |
| dafu-redis | Up (healthy) | AOF 开启，卷 `redis-data` |
| dafu-minio | Up (healthy) | 健康检查走 `curl -f`（镜像内无 wget） |
| dafu-backend | Up (healthy) | 启动日志出现「封面对象自愈：内置 147，上传 147，失败 0」 |
| dafu-frontend | Up | 对外 `8095:80` |
| dafu-matting | Up（profile） | `--profile matting` 单独拉起，回验后停止 |

健康检查与页面回验：

```bash
curl -s http://127.0.0.1:8095/api/health        # ok
curl -I http://127.0.0.1:8095/                  # HTTP/1.1 200
docker compose logs backend | grep 'DEBUG'      # 无调试输出，DEBUG=false 生效
```

主链路冒烟（登录 → 点餐/地图 → 社区 → 我的）全部通过，图片无 404 裂图。

## 六、回滚验证

```bash
docker tag dafu-backend:v1.0-alpha  dafu-backend:rollback
docker tag dafu-frontend:v1.0-alpha dafu-frontend:rollback
# .env 中 DAFU_TAG=rollback 后
docker compose up -d
```

- 回滚只替换 backend / frontend / matting 三个镜像，mysql / redis / minio 数据卷保持不动，数据不丢。
- 回滚后 `/api/health` 仍为 `ok`，页面可正常打开。

## 七、结论

- 离线包 SHA256 校验通过，`docker load` 六镜像齐全，tag 对齐后六容器全部拉起，健康检查与主链路冒烟通过。
- P0-5 第 7、8 项据此判定「通过」，双签记录见 `p0-5-release-checklist.md`。
