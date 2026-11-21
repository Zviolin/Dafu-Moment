#!/usr/bin/env bash
# 一键本地校验：格式 → 编译 → 静态检查 → 单元测试。
# 用法：bash scripts/verify.sh
set -euo pipefail
cd "$(dirname "$0")/.."

GO="${GO:-go}"

echo "== gofmt =="
unformatted="$("$GO" fmt ./...)"
if [ -n "$unformatted" ]; then
  echo "以下包已被 gofmt 自动格式化，请重新提交："
  echo "$unformatted"
  exit 1
fi

echo "== go build =="
"$GO" build ./...

echo "== go vet =="
"$GO" vet ./...

echo "== go test =="
"$GO" test ./...

echo "全部通过。"