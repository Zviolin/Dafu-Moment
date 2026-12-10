#!/usr/bin/env bash
# 大福食刻 · 数据库结构迁移（幂等，可重复执行）
# 用途：镜像升级到旧数据卷时补齐新增的表 / 列（如 follow_relation、post.media、post.visibility）
# 用法：bash migrate.sh              # 迁移 + 重启 backend/frontend
#       bash migrate.sh --no-restart # 只迁移，不重启容器
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
    echo "缺 .env：先 cp .env.example .env 并修改密码与密钥"
    exit 1
fi

set -a; . ./.env; set +a
DB_NAME="${DB_NAME:-dafu}"

echo "1/3 等待 MySQL 就绪..."
for i in $(seq 1 60); do
    if docker exec dafu-mysql mysqladmin ping -uroot -p"$DB_PASSWORD" --silent >/dev/null 2>&1; then
        break
    fi
    if [ "$i" -eq 60 ]; then
        echo "MySQL 120 秒内未就绪，请先 docker compose ps 检查 dafu-mysql"
        exit 1
    fi
    sleep 2
done

echo "2/3 按序执行 sql/migrations/*.sql（全部幂等）..."
for f in sql/migrations/*.sql; do
    echo "  -> $(basename "$f")"
    # 迁移文件里的 USE dafu 会无视 .env 的 DB_NAME；执行前剥掉，统一落到 $DB_NAME
    grep -v -E '^[[:space:]]*USE[[:space:]]+' "$f" | docker exec -i dafu-mysql mysql -uroot -p"$DB_PASSWORD" "$DB_NAME" \
        --default-character-set=utf8mb4 || { echo "迁移失败：$f"; exit 1; }
done

if [ "${1:-}" = "--no-restart" ]; then
    echo "3/3 跳过重启（稍后由调用方统一重启）"
else
    echo "3/3 重启 backend / frontend（后端启动会跑幂等种子补数）..."
    docker compose restart backend
    docker compose restart frontend
fi

echo "迁移完成。验证：curl -s http://localhost:8095/api/community/feed | head -c 200"
