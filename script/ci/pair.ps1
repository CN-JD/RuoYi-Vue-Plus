# Run from the backend root after both checkouts. Verify the event and peer revisions.
param(
    [Parameter(Mandatory)][ValidateSet('backend','ui')][string]$Source,
    [Parameter(Mandatory)][string]$EventSha,
    [Parameter(Mandatory)][string]$PeerSha,
    [string]$UiRoot = (Join-Path $PSScriptRoot '../../../plus-ui'),
    [string]$BaseSha,
    [switch]$Matrix,
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot '../..')
$backend = git rev-parse HEAD
$ui = git -C $UiRoot rev-parse HEAD
$actual = if ($Source -eq 'backend') { @($backend,$ui) } else { @($ui,$backend) }
if ($actual[0] -ne $EventSha -or $actual[1] -ne $PeerSha) { throw 'Unexpected checkout pair' }
$refs = @{ UiRoot=$UiRoot }
if ($BaseSha -and $BaseSha -notmatch '^0+$') {
    if ($Source -eq 'backend') { $refs.BaseRef = $BaseSha; $refs.UiBaseRef = 'HEAD' }
    else { $refs.UiBaseRef = $BaseSha }
}
$info = ./dev.ps1 context @refs | ConvertFrom-Json
if ($Source -eq 'backend' -and $refs.BaseRef) {
    # A pull request cannot replace both a released migration and its checksum.
    $previous = $info.repos.backend.base
    $manifest = 'script/baseline/released-sql.json'
    if (git ls-tree --name-only $previous -- $manifest) {
        $published = git show "${previous}:$manifest" | ConvertFrom-Json -AsHashtable
        $current = Get-Content -Raw $manifest | ConvertFrom-Json -AsHashtable
        foreach ($name in $published.Keys) {
            if ($current[$name] -ne $published[$name]) { throw "Released SQL digest changed: $name" }
        }
    }
}
if (!$info.paired) { throw 'Incompatible baseline versions' }
$summary = @("### AI baseline $($info.baseline)", "- Backend $backend", "- UI $ui",
    "- Affected modules $($info.impact.selected -join ', ')", "- Browser recommendation $($info.impact.browsers)")
$summary | Write-Host
if ($env:GITHUB_STEP_SUMMARY) { $summary | Add-Content $env:GITHUB_STEP_SUMMARY }
./dev.ps1 review -UiRoot $UiRoot
if ($CheckOnly) { return }

npm.cmd install --global pnpm@10.34.5
pnpm.cmd --dir $UiRoot install --frozen-lockfile
# Vite creates the untracked auto-import and component declarations on a fresh runner.
pnpm.cmd --dir $UiRoot build
if ($Matrix) {
    ./script/ci/matrix.ps1 -Directory (Join-Path $env:RUNNER_TEMP 'pilot-servers')
    npm.cmd ci --prefix script/e2e
    node script/e2e/node_modules/@playwright/test/cli.js install chromium firefox webkit
}
./dev.ps1 doctor -UiRoot $UiRoot -WithMatrix:$Matrix
# The MySQL readiness loop handles transient nonzero status explicitly.
$PSNativeCommandUseErrorActionPreference = $false
./dev.ps1 verify all -UiRoot $UiRoot -WithMatrix:$Matrix
$PSNativeCommandUseErrorActionPreference = $true
git diff --exit-code -- .
git -C $UiRoot diff --exit-code -- .
