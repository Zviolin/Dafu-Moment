# 大福食刻 · 成员本地 git 配置脚本（Windows PowerShell）
# 用法（在仓库根目录执行）：
#   powershell -ExecutionPolicy Bypass -File tools\git-setup.ps1 -Member zwl
# 作用：只改本仓库的 .git/config（--local），设置提交署名与协作默认值。
# 成员与 TEAM.md 一致：zwl 张伟林 / fyx 方韵希 / lch 林彩华 / wyf 王一帆 / lqy 林青妍
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('zwl', 'fyx', 'lch', 'wyf', 'lqy')]
    [string]$Member
)

$ErrorActionPreference = 'Stop'

# 定位 git.exe：优先 PATH，其次常见 Git for Windows 安装路径
$git = (Get-Command git -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $git) {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Git\cmd\git.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Git\cmd\git.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe'),
        'D:\Apps\WorkBuddy\versions\5.13.1\resources\vendor\PortableGit\mingw64\bin\git.exe'
    )
    $git = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $git) {
    throw '未找到 git.exe：请先安装 Git for Windows（https://git-scm.com/download/win），或把 git 加入 PATH 后重试。'
}

$members = @{
    zwl = @{ name = '张伟林'; email = '164321595@qq.com'; branch = 'feat/zwl-backend' }
    fyx = @{ name = '方韵希'; email = '2898795253@qq.com'; branch = 'feat/fyx-admin' }
    lch = @{ name = '林彩华'; email = '2393834188@qq.com'; branch = 'feat/lch-data' }
    wyf = @{ name = '王一帆'; email = '3431049716@qq.com'; branch = 'feat/wyf-frontend' }
    lqy = @{ name = '林青妍'; email = '2606086308@qq.com'; branch = 'feat/lqy-pet-ai' }
}
$m = $members[$Member]

& $git config --local user.name  $m.name
& $git config --local user.email $m.email
& $git config --local core.autocrlf false
& $git config --local core.quotepath false
& $git config --local pull.rebase false
& $git config --local push.default current
& $git config --local core.hooksPath .githooks

Write-Host "已配置本仓库提交署名：$($m.name) <$($m.email)>"
Write-Host "建议工作分支：$($m.branch)（git switch $($m.branch)）"
Write-Host '当前配置：'
& $git config --local --list | Select-String -Pattern '^user\.|^core\.|^pull\.|^push\.'
