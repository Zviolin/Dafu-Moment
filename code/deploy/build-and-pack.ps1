# 大福食刻 · Windows 侧构建与离线打包
# 在 code 目录（含 docker-compose.yml）执行：powershell -ExecutionPolicy Bypass -File deploy\build-and-pack.ps1
$ErrorActionPreference = 'Stop'
# 中文路径下 legacy builder 更稳（BuildKit 在中文路径可能崩溃）
$env:DOCKER_BUILDKIT = '0'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tag = 'v1.0-alpha'
$imagesDir = Join-Path $PSScriptRoot 'images'
$sqlDir = Join-Path $PSScriptRoot 'sql'
New-Item -ItemType Directory -Force -Path $imagesDir, $sqlDir | Out-Null

Push-Location $root
try {
    Write-Host '1/6 检查内置封面资源（Go 后端 go:embed + Node seed 镜像共用）...'
    $coverDir = Join-Path $root 'go-backend\assets\covers\cover\202610'
    $storeDir = Join-Path $root 'go-backend\assets\covers\store\202610'
    $coverN = (Get-ChildItem $coverDir -File -ErrorAction SilentlyContinue).Count
    $storeN = (Get-ChildItem $storeDir -File -ErrorAction SilentlyContinue).Count
    if ($coverN -lt 100) { throw "go-backend 内置封面数量异常：$coverN（应 >= 100）" }
    if ($storeN -lt 18) { throw "go-backend 门店实拍数量异常：$storeN（应为 18）" }
    Write-Host "内置封面：$coverN 张，门店实拍：$storeN 张"

    Write-Host '2/6 构建业务镜像（Go backend / frontend / matting）...'
    docker compose build
    if ($LASTEXITCODE -ne 0) { throw 'docker compose build 失败' }

    Write-Host '3/6 构建 Node 种子镜像（dafu-seed，仅空库首次部署时跑一次）...'
    docker compose -f docker-compose.yml -f docker-compose.node.yml build backend
    if ($LASTEXITCODE -ne 0) { throw 'Node 种子镜像构建失败' }
    docker tag dafu-backend-node:latest "dafu-seed:$tag"
    $seedN = (& docker run --rm --entrypoint sh "dafu-seed:$tag" -c 'find /app/assets/covers -type f | wc -l' 2>$null).Trim()
    if ([int]$seedN -lt 165) { throw "dafu-seed 内置封面数量异常：$seedN（应为 165）" }
    Write-Host "dafu-seed 内置封面：$seedN 张"

    Write-Host "4/6 打 tag：$tag"
    docker tag dafu-backend:latest  "dafu-backend:$tag"
    docker tag dafu-frontend:latest "dafu-frontend:$tag"
    docker tag dafu-matting:latest  "dafu-matting:$tag"

    Write-Host '5/6 拉取三个基础镜像...'
    docker pull mysql:8.0; if ($LASTEXITCODE -ne 0) { Write-Warning 'mysql:8.0 拉取失败，使用本地镜像' }
    docker pull redis:7-alpine; if ($LASTEXITCODE -ne 0) { Write-Warning 'redis:7-alpine 拉取失败，使用本地镜像' }
    docker pull minio/minio:latest; if ($LASTEXITCODE -ne 0) { Write-Warning 'minio 拉取失败，使用本地镜像' }

    Write-Host '6/6 导出离线镜像包（同步 init.sql / migrations）...'
    Copy-Item (Join-Path $root 'backend\sql\init.sql') (Join-Path $sqlDir 'init.sql') -Force
    $migSrc = Join-Path $root 'backend\sql\migration'
    $migDst = Join-Path $sqlDir 'migrations'
    if (Test-Path $migDst) { Remove-Item $migDst -Recurse -Force }
    Copy-Item $migSrc $migDst -Recurse -Force

    $tar = Join-Path $imagesDir 'dafu-images.tar'
    if (Test-Path $tar) { Remove-Item $tar -Force }
    docker save -o $tar `
        mysql:8.0 redis:7-alpine minio/minio:latest `
        "dafu-backend:$tag" "dafu-frontend:$tag" "dafu-matting:$tag" "dafu-seed:$tag"
    if ($LASTEXITCODE -ne 0) { throw 'docker save 失败' }

    $hash = (Get-FileHash $tar -Algorithm SHA256).Hash
    # 用 ascii 写出，避免 Windows PowerShell 的 utf8 带 BOM 导致 Linux sha256sum -c 解析失败
    [System.IO.File]::WriteAllText((Join-Path $imagesDir 'SHA256SUMS.txt'), "$hash  dafu-images.tar`n", [System.Text.Encoding]::ASCII)

    $size = [math]::Round((Get-Item $tar).Length / 1GB, 2)
    Write-Host "完成：$tar（$size GB）"
    Write-Host "SHA256：$hash"
    Write-Host "建表脚本已同步：$sqlDir\init.sql；迁移脚本：$sqlDir\migrations（25 个）"
} finally {
    Pop-Location
}
