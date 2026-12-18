# PowerShell 7. Run from any directory. Scope "all" covers the four reference modules.
[CmdletBinding()]
param(
    [Parameter(Position=0)][ValidateSet('verify','generate','diff')][string]$Action = 'verify',
    [Parameter(Position=1)][ValidateSet('all','api','e2e','permissions','browsers','cluster','changed','system','serial','category','userGroup','dataChange','gen')][string]$Scope = 'all',
    [string]$UiRoot = (Join-Path $PSScriptRoot '../plus-ui'),
    [string]$MySqlHome,
    [string]$RedisHome = $env:PILOT_REDIS_HOME,
    [switch]$WithE2E,
    [switch]$WithMatrix,
    [switch]$Offline
)
$ErrorActionPreference = 'Stop'
$features = @('serial','category','userGroup','dataChange')
$tests = @{serial='SerialRuleTest'; category='CategoryTest'; userGroup='UserGroupTest'; dataChange='DataChangeTest'}

function Get-PilotChanges([string]$Root) {
    $changes = git -C $Root diff --name-only HEAD
    if ($LASTEXITCODE) { throw "Cannot inspect $Root" }
    $new = git -C $Root ls-files --others --exclude-standard
    if ($LASTEXITCODE) { throw "Cannot inspect untracked files in $Root" }
    return @($changes) + @($new)
}

function Invoke-PilotTests {
    $modules = @()
    $suites = @{}
    if ($selected.Count) {
        $modules += 'ruoyi-modules/ruoyi-system'
        $suites['system'] = @('FeatureContractTest','OpenApiExportTest')
        if ($Action -eq 'verify' -and $Scope -ne 'api') {
            $suites['system'] += @($selected | ForEach-Object { $tests[$_] })
        }
    }
    if ($runGen) {
        $modules += 'ruoyi-modules/ruoyi-gen'
        $suites['gen'] = @('FeatureTemplateTest')
    }
    $names = $suites.Values | ForEach-Object { $_ }
    $parameters = @('-pl', ($modules -join ','), '-am', 'test', ('-Dtest=' + ($names -join ',')), '-Dsurefire.failIfNoSpecifiedTests=false')
    if ($Offline) { $parameters += '-o' }
    $started = Get-Date
    & .\mvnw.cmd @parameters
    if ($LASTEXITCODE) { throw 'Maven verification failed' }
    foreach ($module in $suites.Keys) {
        foreach ($name in $suites[$module]) {
            $report = @(Get-ChildItem "ruoyi-modules/ruoyi-$module/target/surefire-reports" -Filter "TEST-*.$name.xml")
            if ($report.Count -ne 1 -or $report[0].LastWriteTime -lt $started) { throw "Missing fresh report for $name" }
            $result = ([xml](Get-Content -Raw $report[0].FullName)).testsuite
            if ([int]$result.tests -lt 1 -or [int]$result.skipped -ne 0) { throw "Missing or skipped tests in $name" }
        }
    }
}

Push-Location $PSScriptRoot
try {
    $UiRoot = (Resolve-Path $UiRoot).Path
    if (!(Test-Path (Join-Path $UiRoot 'src/utils/request.ts'))) { throw "Invalid plus-ui root: $UiRoot" }
    if ($WithMatrix) { $WithE2E = $true }
    if ($Scope -in @('e2e','permissions','browsers','cluster') -or $WithE2E) {
        if ($Action -ne 'verify') { throw 'Use verify e2e or verify all -WithE2E' }
        if (!$MySqlHome) { $MySqlHome = $env:PILOT_MYSQL_HOME }
        if (!$MySqlHome -or !$RedisHome) { throw 'Provide -MySqlHome and -RedisHome for isolated browser tests' }
        $browserArgs = @{UiRoot=$UiRoot; MySqlHome=$MySqlHome; RedisHome=$RedisHome; Offline=$Offline; PermissionsOnly=($Scope -eq 'permissions'); MultiBrowser=($WithMatrix -or $Scope -eq 'browsers'); Cluster=($WithMatrix -or $Scope -eq 'cluster')}
        if ($Scope -in @('e2e','permissions','browsers','cluster')) {
            & ./script/e2e/run.ps1 @browserArgs
            Write-Host "Completed verify $Scope"
            return
        }
    }
    $full = $Scope -eq 'all'
    if ($Action -eq 'diff' -and $Scope -eq 'gen') { throw 'Use diff api or diff <module>' }
    $runGen = $Action -ne 'diff' -and ($full -or $Scope -eq 'gen')
    $selected = @($features | Where-Object { $Scope -in @('all','api','system',$_) })
    if ($Scope -eq 'changed') {
        $paths = @(Get-PilotChanges $PSScriptRoot) + @(Get-PilotChanges $UiRoot)
        $selected = @($features | Where-Object { $paths -match "/$_/" })
        $runGen = [bool]($paths -match '/ruoyi-gen/|/tool/gen/')
        # Shared, unknown or deleted infrastructure should never cause checks to be skipped.
        if (!$paths.Count -or ($paths -notmatch '/(serial|category|userGroup|dataChange|ruoyi-gen)/|/tool/gen/')) {
            $full = $true
            $selected = $features
            $runGen = $true
        }
    }
    if ($Action -eq 'diff') {
        $runGen = $false
        if (!$selected.Count) { $selected = $features }
    }
    if ($Action -eq 'verify' -and $selected -contains 'dataChange') { $selected = $features }
    Write-Host "Modules: $selected | templates: $runGen"
    if ($MySqlHome -and $Scope -ne 'api' -and $Action -eq 'verify' -and $selected.Count) {
        & ./script/test-mysql.ps1 -MySqlHome $MySqlHome -Verify { Invoke-PilotTests }
    } else {
        Invoke-PilotTests
    }

    if ($selected.Count) {
        & node script/openapi/sync.mjs $Action.ToLowerInvariant() $UiRoot @selected
        if ($LASTEXITCODE) { throw 'OpenAPI contract check failed' }
        if ($Action -eq 'diff') { return }
        & node script/openapi/sync.test.mjs $UiRoot
        if ($LASTEXITCODE) { throw 'OpenAPI generator tests failed' }
    }
    if ($runGen) { & ./script/test-generated-ui.ps1 -Ui $UiRoot }
    if ($selected.Count) {
        Set-Location $UiRoot
        & .\node_modules\.bin\vue-tsc.cmd --noEmit
        if ($LASTEXITCODE) { throw 'Vue type check failed' }
        if ($full -and $Action -eq 'verify') {
            & .\node_modules\.bin\vite.cmd build --mode production
            if ($LASTEXITCODE) { throw 'Production build failed' }
        }
    }
    if ($WithE2E) {
        Set-Location $PSScriptRoot
        & ./script/e2e/run.ps1 @browserArgs
    }
    Write-Host "Completed $Action $Scope"
} finally {
    Pop-Location
}
