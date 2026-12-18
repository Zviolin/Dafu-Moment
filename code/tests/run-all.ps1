# 大福食刻 · 一键跑全量自动化测试（Windows PowerShell 5.1+）
#
# 前置：
#   1) 服务已启动：cd code; docker compose up -d
#   2) 后端 DEBUG=true（验证码回显 debugCode；仅测试环境）
#   3) Node 20+；在 code/tests 下 npm ci；Playwright chromium 已安装
#
# 用法：
#   cd code\tests
#   powershell -ExecutionPolicy Bypass -File .\run-all.ps1            # 全部层 + 报告
#   powershell -ExecutionPolicy Bypass -File .\run-all.ps1 -Fast      # 跳过 e2e-verify 与 rounds-10
#   powershell -ExecutionPolicy Bypass -File .\run-all.ps1 -NoUnit    # 不重跑单元层
param(
    [switch]$Fast,
    [switch]$NoUnit
)

$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

New-Item -ItemType Directory -Force -Path 'report/logs', 'report/results' | Out-Null

# 清掉限流计数键，避免上一轮残留导致 429
try {
    $keys = & docker exec dafu-redis redis-cli --scan --pattern 'rl:*' 2>$null
    foreach ($k in $keys) { if ($k) { & docker exec dafu-redis redis-cli del $k 2>$null | Out-Null } }
} catch { }

# 等待服务健康
Write-Host '== 等待服务健康 =='
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $r = Invoke-WebRequest -Uri 'http://localhost:8095/api/health' -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { Start-Sleep -Seconds 2 }
}
if (-not $ok) { Write-Host '服务未就绪：请先 cd code; docker compose up -d'; exit 1 }

function Invoke-Suite {
    param([string]$Key, [string]$Script, [string[]]$Args2 = @())
    Write-Host '=================================================================='
    Write-Host "▶ $Key"
    Write-Host '=================================================================='
    $log = Join-Path 'report/logs' "$Key.log"
    $errLog = Join-Path 'report/logs' "$Key.err.log"
    $p = Start-Process -FilePath 'node' -ArgumentList (@($Script) + $Args2) -NoNewWindow -Wait -PassThru -RedirectStandardOutput $log -RedirectStandardError $errLog
    $tail = Get-Content $log -Tail 40 -ErrorAction SilentlyContinue | Select-String -Pattern '结果:|总计|通过 \d+ / 失败|passed' | Select-Object -Last 1
    Write-Host "  exit=$($p.ExitCode)  $tail"
    Write-Host ''
}

Invoke-Suite 'full-smoke' 'full-smoke.mjs'
Invoke-Suite 'api-integration' 'api-integration.test.mjs'
Invoke-Suite 'api-negative' 'api-negative.test.mjs'
Invoke-Suite 'concurrency' 'concurrency.test.mjs'
Invoke-Suite 'verify-consolidation' 'verify-consolidation.mjs'
if (-not $Fast) {
    Invoke-Suite 'e2e-verify' 'e2e-verify.test.mjs'
    Invoke-Suite 'rounds-10' 'rounds-10-acceptance.test.mjs'
} else {
    Write-Host '（-Fast：跳过 e2e-verify 与 rounds-10）'
}
Invoke-Suite 'ui-smoke' 'ui-smoke.test.mjs'

Write-Host '=================================================================='
Write-Host '▶ 汇总报告 report.mjs'
Write-Host '=================================================================='
if ($NoUnit) { & node report.mjs --no-unit } else { & node report.mjs }
exit $LASTEXITCODE
