# 仅更新前端镜像（在线热替换）

> 本次改动只涉及前端页面（去掉「大家还在搜」那一行），**只有 `dafu-frontend` 需要换**。
> 后端、matting 业务镜像与 mysql/redis/minio 官方镜像都不受影响，不用重新打包。

## 一、产物

| 项 | 值 |
|---|---|
| 文件 | `deploy/images/dafu-images.tar`（完整包，6 个镜像） |
| 大小 | 813.8 MB（853,298,176 字节） |
| 包含 | `dafu-frontend:v1.0-alpha`（新构建）+ `dafu-backend:v1.0-alpha` + `dafu-matting:v1.0-alpha` + `mysql:8.0` + `redis:7-alpine` + `minio/minio:latest` |
| SHA-256 | `439A834364B449B016173827AF7860C0DD04299AC59D924F83689C3B0F09E104` |
| 校验文件 | `deploy/images/SHA256SUMS.txt` |

完整包自包含，服务器无需联网拉镜像；加载时同名 tag 会被覆盖，未变的镜像内容不变。

## 二、本地重新生成（需要时）

```powershell
# 在 code 目录（含 docker-compose.yml）执行
docker compose build frontend
docker tag dafu-frontend:latest dafu-frontend:v1.0-alpha
# 导出完整包（六个镜像）
docker save -o deploy\images\dafu-images.tar `
  mysql:8.0 redis:7-alpine minio/minio:latest `
  dafu-backend:v1.0-alpha dafu-frontend:v1.0-alpha dafu-matting:v1.0-alpha
```

## 三、服务器上执行

把 `dafu-images.tar` 与 `SHA256SUMS.txt` 放到服务器 `deploy/images/` 下，然后：

```bash
cd <deploy 目录>

# 1. 校验完整性
cd images && sha256sum -c SHA256SUMS.txt && cd ..

# 2. 加载镜像（同名 tag 覆盖；旧层仍保留，便于回滚）
docker load -i images/dafu-images.tar

# 3. 只重建前端容器（后端不动，避免重建导致后端 IP 变化）
docker compose up -d --no-deps frontend

# 4. 验证
docker compose ps frontend
curl -fsS -o /dev/null -w "frontend HTTP %{http_code}\n" http://localhost:8095/
```

第 4 步应输出 `frontend HTTP 200`。浏览器强制刷新（Ctrl+F5）确认搜索页顶部不再有「大家还在搜」。

> 注意：**不要**用 `docker compose up -d` 全量重建。全量重建会替换 backend 容器、改变其容器 IP，可能触发 Nginx 反代 502（需重启 frontend 恢复）。
> 若确实全量重建了，补一条 `docker compose restart frontend` 即可恢复。

## 四、回滚

旧镜像层还留在服务器本地（`docker images | grep dafu-frontend`），用旧 ID 重新打 tag 再起一次即可：

```bash
docker tag <旧镜像ID> dafu-frontend:v1.0-alpha
docker compose up -d --no-deps frontend
```