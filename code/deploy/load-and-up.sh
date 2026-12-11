#!/usr/bin/env bash
# 大福食刻 · Linux 服务器加载镜像并启动（首次部署 / 整包重装）
# 顺序：校验镜像 → 加载 → 启动五容器 → 种子（空库时灌演示数据/词库/封面）→ 迁移 → 健康检查
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
    echo "缺 .env：先 cp .env.example .env 并修改密码与密钥"
    exit 1
fi

echo "1/5 校验并加载离线镜像..."
if [ -f images/SHA256SUMS.txt ]; then
    sha256sum -c images/SHA256SUMS.txt
fi
docker load -i images/dafu-images.tar

echo "2/5 启动五容器（mysql/redis/minio/backend/frontend；matting 走 profile）..."
docker compose up -d

echo "3/5 种子初始化（幂等：库里已有用户时跳过种子；补齐词库/封面/AI 供应商）..."
if docker image inspect "dafu-seed:${DAFU_TAG:-v1.0-alpha}" >/dev/null 2>&1; then
    docker compose --profile seed run --rm seed
else
    echo "  未找到 dafu-seed 镜像，跳过（旧数据卷/已有数据不受影响）"
fi

echo "4/5 数据库结构迁移（幂等，补齐旧数据卷缺的表/列）..."
bash migrate.sh

echo "5/5 等待后端就绪并健康检查..."
for i in $(seq 1 30); do
    if curl -fsS -o /dev/null http://localhost:8095/api/health; then break; fi
    sleep 2
done
docker compose ps
curl -fsS -o /dev/null -w "frontend HTTP %{http_code}\n" http://localhost:8095/
# 封面自愈校验：后端启动时会把镜像内置封面补齐到 MinIO，这里验证一张种子封面可访问
curl -fsS -o /dev/null -w "cover HTTP %{http_code}\n" http://localhost:8095/img/cover/202610/e801c3913a0e517f.jpg
# 门店实拍校验：store/ 对象键同样由内置资源自愈
curl -fsS -o /dev/null -w "store-cover HTTP %{http_code}\n" http://localhost:8095/img/store/202610/215ef5931e8d2134.jpg
# 社区流校验：依赖 follow_relation 表与 post.visibility / post.media 列
curl -fsS -o /dev/null -w "community HTTP %{http_code}\n" http://localhost:8095/api/community/feed
# 种子校验：公共点位接口应返回非空列表（空库且未跑种子时会为空）
curl -fsS -o /dev/null -w "canteens HTTP %{http_code}\n" http://localhost:8095/api/canteens

echo "完成。日志：docker compose logs -f backend"
