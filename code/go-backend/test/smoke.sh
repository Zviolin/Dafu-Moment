#!/usr/bin/env bash
# 运行中服务的冒烟测试（集成层）。
#
# 用法：
#   BASE_URL=http://127.0.0.1:3000 bash test/smoke.sh   # compose 默认后端（Go）
#   BASE_URL=http://127.0.0.1:3001 bash test/smoke.sh   # 本地 go run 时
#
# 只读接口，不写库；任一项失败即退出非 0。
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
PYTHON="${PYTHON:-python}"
fail=0

json_get() {
  "$PYTHON" -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1], ""))' "$1"
}

# check <name> <path> <期望 code>
check() {
  local name="$1" path="$2" want="$3" body code
  if ! body="$(curl -fsS --max-time 10 "$BASE_URL$path")"; then
    echo "FAIL $name（$path 请求失败）"
    fail=1
    return
  fi
  code="$(printf '%s' "$body" | json_get code)"
  if [ "$code" != "$want" ]; then
    echo "FAIL $name（code=$code want=$want）"
    echo "     $body" | head -c 300
    echo
    fail=1
    return
  fi
  echo "ok   $name"
}

# check_status <name> <path> <期望 HTTP 状态>
check_status() {
  local name="$1" path="$2" want="$3" got
  got="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE_URL$path" || true)"
  if [ "$got" != "$want" ]; then
    echo "FAIL $name（status=$got want=$want）"
    fail=1
    return
  fi
  echo "ok   $name"
}

echo "BASE_URL=$BASE_URL"
check "健康检查" "/api/health" "0"
check "点位分页" "/api/points?page=1" "0"
check "点位地图" "/api/points/map" "0"
check "菜品筛选" "/api/dishes?page=1&size=1" "0"
check "档口列表" "/api/stations" "0"
check "筛选关键词" "/api/filters/keywords" "0"
check "搜索" "/api/search?q=%E9%A5%AD" "0"
check "推荐" "/api/recommendations" "0"
check "榜单" "/api/rankings?dim=hot&period=week" "0"
check "品类聚合" "/api/categories" "0"
check_status "未登录访问管理后台" "/api/admin/dashboard" "401"
check_status "不存在的接口" "/api/not-exist" "404"

if [ "$fail" -ne 0 ]; then
  echo "冒烟测试失败。"
  exit 1
fi
echo "冒烟测试全部通过。"