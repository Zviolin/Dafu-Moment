#!/usr/bin/env bash
# 门店实拍封面接入：把 deploy/store-images 的 18 张图上传到 MinIO 的 store/202610/
# 幂等：已存在且大小一致的对象会跳过；可重复执行
# 前置：已 docker load 镜像、docker compose up -d；执行后还需跑 sql 迁移（migrate.sh 会自动做）
set -euo pipefail

cd "$(dirname "$0")"

TAG="${DAFU_TAG:-v1.0-alpha}"
NET="dafu_default"

echo "1/2 上传门店实拍图到 MinIO（store/202610/）..."
docker run --rm --network "$NET" \
    -v "$PWD/store-images:/covers:ro" \
    -v "$PWD/upload-store-covers.js:/app/up.js:ro" \
    --entrypoint node "dafu-backend:$TAG" /app/up.js

echo "2/2 回写门店封面（幂等 SQL，仅更新仍为 preset/空值的行）..."
if [ -f .env ]; then set -a; . ./.env; set +a; fi
DB_NAME="${DB_NAME:-dafu}"
DB_PASSWORD="${DB_PASSWORD:?请先在 deploy/.env 配置 DB_PASSWORD}"
docker exec -i dafu-mysql sh -c "mysql --default-character-set=utf8mb4 -uroot -p'$DB_PASSWORD' '$DB_NAME'" \
    < sql/migrations/025_store_covers.sql

echo "完成。验证：curl -o /dev/null -w '%{http_code}\\n' http://localhost:8095/img/store/202610/215ef5931e8d2134.jpg"