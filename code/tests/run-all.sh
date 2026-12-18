#!/usr/bin/env bash
# 大福食刻 · 一键跑全量自动化测试（Linux / macOS / Git Bash / WSL）
#
# 前置：
#   1) 服务已启动：cd code && docker compose up -d   （六容器 healthy）
#   2) 后端 DEBUG=true（验证码回显 debugCode；仅测试环境，生产必须 false）
#   3) Node 20+；code/tests 已 npm ci；Playwright chromium 已安装（npx playwright install chromium）
#
# 用法：
#   cd code/tests && bash run-all.sh            # 跑全部层 + 生成报告
#   bash run-all.sh --fast                      # 跳过 rounds-10（~10 分钟）与 e2e-verify
#   bash run-all.sh --no-unit                   # 不重跑单元层（复用上次结果）
#
# 产物：report/logs/*.log、report/results/*.json、report/report.html、report/report.json、report/SUMMARY.md
set -uo pipefail
cd "$(dirname "$0")"

FAST=0
NO_UNIT=""
for a in "$@"; do
  case "$a" in
    --fast) FAST=1 ;;
    --no-unit) NO_UNIT="--no-unit" ;;
  esac
done

mkdir -p report/logs report/results
NODE="${NODE:-node}"

# 清掉限流计数键，避免上一轮测试残留导致 429
if command -v docker >/dev/null 2>&1; then
  docker exec dafu-redis redis-cli --scan --pattern 'rl:*' 2>/dev/null | while read -r k; do
    docker exec dafu-redis redis-cli del "$k" >/dev/null 2>&1 || true
  done
fi

# 等待服务健康
echo "== 等待服务健康 =="
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://localhost:8095/api/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS --max-time 3 http://localhost:8095/api/health || { echo "服务未就绪：请先 cd code && docker compose up -d"; exit 1; }
echo

run_one() {
  local key="$1"; shift
  echo "=================================================================="
  echo "▶ $key"
  echo "=================================================================="
  set +e
  "$@" > "report/logs/${key}.log" 2>&1
  local code=$?
  set -e
  local tail_line
  tail_line="$(grep -E '结果:|总计|通过 [0-9]+ / 失败|\[[a-z-]+\] .*passed' "report/logs/${key}.log" | tail -1 || true)"
  echo "  exit=${code}  ${tail_line}"
  echo
  return 0
}

set -e
run_one full-smoke          "$NODE" full-smoke.mjs
run_one api-integration     "$NODE" api-integration.test.mjs
run_one api-negative        "$NODE" api-negative.test.mjs
run_one concurrency         "$NODE" concurrency.test.mjs
run_one verify-consolidation "$NODE" verify-consolidation.mjs
if [ "$FAST" -eq 0 ]; then
  run_one e2e-verify        "$NODE" e2e-verify.test.mjs
  run_one rounds-10         "$NODE" rounds-10-acceptance.test.mjs
else
  echo "（--fast：跳过 e2e-verify 与 rounds-10）"
fi
run_one ui-smoke            "$NODE" ui-smoke.test.mjs
set +e

echo "=================================================================="
echo "▶ 汇总报告 report.mjs ${NO_UNIT}"
echo "=================================================================="
# shellcheck disable=SC2086
"$NODE" report.mjs $NO_UNIT
RC=$?
exit $RC
