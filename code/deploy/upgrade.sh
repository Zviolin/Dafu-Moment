#!/usr/bin/env bash
# 大福食刻 · 仅升级（已有数据卷 / 已部署过）：
# 校验 → 加载 → 只重建 backend / frontend（避免全量重建导致 backend IP 变化引发 /api 502）
# 不跑种子（库里已有数据；种子脚本本身幂等，需要时手动 docker compose --profile seed run --rm seed）
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
    echo "缺 .env：先 cp .env.example .env 并修改密码与密钥"
    exit 1
fi

echo "1/4 校验并加载离线镜像..."
if [ -f images/SHA256SUMS.txt ]; then
    sha256sum -c images/SHA256SUMS.txt
fi
docker load -i images/dafu-images.tar

echo "2/4 迁移数据库结构（幂等；会重启 backend/frontend）..."
bash migrate.sh --no-restart

echo "3/4 重建 backend 与 frontend（后端换镜像后必须重建前端，刷新 Nginx 上游 IP）..."
docker compose up -d --force-recreate backend
sleep 3
docker compose up -d --force-recreate frontend

echo "4/4 等待后端就绪并健康检查..."
for i in $(seq 1 30); do
    if curl -fsS -o /dev/null http://localhost:8095/api/health; then break; fi
    sleep 2
done
docker compose ps
curl -fsS -o /dev/null -w "frontend HTTP %{http_code}\n" http://localhost:8095/
curl -fsS -o /dev/null -w "API HTTP %{http_code}\n" http://localhost:8095/api/canteens

echo "完成。日志：docker compose logs -f backend"
