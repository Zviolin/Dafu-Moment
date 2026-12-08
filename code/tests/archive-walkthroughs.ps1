# Archive one-off walkthrough scripts into archive/.
# Run from code/tests:  powershell -ExecutionPolicy Bypass -File .\archive-walkthroughs.ps1
# ASCII-only on purpose: PowerShell 5.1 reads .ps1 as GBK and mangles UTF-8 Chinese.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

New-Item -ItemType Directory -Force -Path archive | Out-Null

$files = @(
    'walkthrough-d2-t09-t30-ac13.md',
    'api-assert-d2-t09-t30.mjs',
    'api-task-pet-social.test.mjs',
    'walkthrough-r100-localstorage-backend.test.mjs',
    'walkthrough-r39.test.mjs','walkthrough-r40.test.mjs','walkthrough-r41.test.mjs',
    'walkthrough-r42.test.mjs','walkthrough-r43.test.mjs','walkthrough-r44.test.mjs',
    'walkthrough-r45.test.mjs','walkthrough-r46.test.mjs','walkthrough-r47.test.mjs',
    'walkthrough-r48.test.mjs','walkthrough-r49.test.mjs','walkthrough-r50.test.mjs',
    'walkthrough-r51b-captcha.test.mjs','walkthrough-r52-ai-fab.test.mjs',
    'walkthrough-r52-fzu-cas.test.mjs','walkthrough-r53-ai-input.test.mjs',
    'walkthrough-r55-ai-rec-map.test.mjs','walkthrough-r69-proto.test.mjs',
    'walkthrough-r70-proto-full.test.cjs','walkthrough-r71-checkin.test.mjs',
    'walkthrough-r72-me-records.test.mjs','walkthrough-r73-review-dim-sort.test.mjs',
    'walkthrough-r74-favorite-groups.test.mjs','walkthrough-r75-takeout-type.test.mjs',
    'walkthrough-r76-station-map.test.mjs','walkthrough-r77-station-compare.test.mjs',
    'walkthrough-r80-fzu-initial-password.test.mjs','walkthrough-r80-fzu-password-ui.test.mjs',
    'walkthrough-r81-qa-doc-edge.test.mjs','walkthrough-r81-qa-doc-fixes.test.mjs',
    'walkthrough-r81-qa-doc-ui.test.mjs','walkthrough-r82-doc-bugs.test.mjs',
    'walkthrough-r83-avatar-display.test.mjs','walkthrough-r84-real-dish-covers.test.mjs',
    'walkthrough-r86-user-profile.test.mjs','walkthrough-r87-pet-rank.test.mjs',
    'walkthrough-r88-cover-media.test.mjs','walkthrough-r89-ai-test.mjs',
    'walkthrough-r90-taste-profile.test.mjs','walkthrough-r92-notification-merge.test.mjs',
    'walkthrough-r93-recommend-reason.test.mjs','walkthrough-r94-taste-contract.test.mjs',
    'walkthrough-r95-follow.test.mjs','walkthrough-r96-community-comment.test.mjs',
    'walkthrough-r97-draft.test.mjs','walkthrough-r98-guide-marker.test.mjs',
    'walkthrough-r99-growth-task.test.mjs',
    'run-r83-regression.ps1','cleanup-r82-test-data.sql'
)

$moved = 0
foreach ($f in $files) {
    if (Test-Path $f) { Move-Item $f archive/; $moved++ }
}
Write-Host "Archived $moved files into archive/"
Write-Host ""

if (Test-Path 'stage-routes.json') {
    Copy-Item 'stage-routes.json' 'archive/stage-routes.json' -Force
    Write-Host "stage-routes.json copied into archive/ for standalone use"
    Write-Host ""
}

Write-Host "Remaining in tests root (main tests + helpers):"
Get-ChildItem -File | Select-Object -ExpandProperty Name
