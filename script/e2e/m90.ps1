param(
    [Parameter(Mandatory)][string]$Baseline,
    [Parameter(Mandatory)][string]$Workspace,
    [Parameter(Mandatory)][string]$MySqlHome,
    [Parameter(Mandatory)][string]$RedisHome
)
$ErrorActionPreference='Stop'
$base=(Resolve-Path -LiteralPath $Baseline).Path
$id=(Get-Content "$base/baseline.sha256" -Raw).Trim()
$source=$PWD.Path
$attempt=[guid]::NewGuid().ToString('N')
$root=Join-Path $base 'runs'
$null=New-Item -ItemType Directory -Force $root
$work=[IO.Path]::GetFullPath($Workspace,$source)
if(Test-Path -LiteralPath $work){throw 'Use a new workspace for every attempt'}
if($env:M83_CONTROL -eq '1'){throw 'Disable M83_CONTROL before M9 replay'}
$clock=[Diagnostics.Stopwatch]::StartNew()
$plan=[ordered]@{attempt=$attempt;baseline=$id;sample='M90-repair';started=[datetime]::UtcNow.ToString('o')}
$plan|ConvertTo-Json -Compress|Add-Content "$base/attempts.jsonl" -Encoding utf8
$dir=(New-Item -ItemType Directory "$root/$attempt").FullName
$state=[ordered]@{attempt=$attempt;baseline=$id;status='running';stage='restore';humanMinutes=$null}
$original=@($env:M90_ATTEMPT,$env:M90_BUILD,$env:M90_EVENTS)
$state|ConvertTo-Json|Set-Content "$dir/run.json"
function Test-RestoredSources([string]$Mode){
    $result=node "$source/script/e2e/m90-source.mjs" $Mode $base $work $id
    if($LASTEXITCODE){throw "Source $Mode failed"}
    $result|Set-Content "$dir/$Mode.json"
}
try {
    Test-RestoredSources restore
    $backend="$work/RuoYi-Vue-Plus"
    $ui="$work/plus-ui"
    foreach($item in @('RuoYi-Vue-Plus/script/e2e','plus-ui')){
        $deps=(Resolve-Path "../$item/node_modules").Path
        $null=New-Item -ItemType Junction -Path "$work/$item/node_modules" -Target $deps
    }
    $state.restoreMs=$clock.ElapsedMilliseconds
    $state.stage='build'
    Push-Location $backend
    try {
        . ./script/baseline/build.ps1
        Invoke-PilotMaven @('-pl','ruoyi-admin','-am','package','-DskipTests','-Dpilot.classifier=e2e','-o') *> target-m90-build.log
        $state.buildMs=$clock.ElapsedMilliseconds-$state.restoreMs
        $jar='ruoyi-admin/target/verify/ruoyi-admin-e2e.jar'
        $edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
        $env:M90_ATTEMPT=$attempt
        $env:M90_EVENTS="$dir/events.jsonl"
        $build=[ordered]@{
            baseline=$id;jar=(Get-FileHash $jar).Hash;seed=(Get-FileHash script/e2e/roles.sql).Hash
            edge=(Get-Item $edge).VersionInfo.ProductVersion;node=(node -v);jdk=(Get-Content "$env:JAVA_HOME/release"|Where-Object {$_ -match '^JAVA_VERSION='})
            mysql=(& "$MySqlHome/bin/mysqld.exe" --version);redis=(& "$RedisHome/redis-server.exe" --version)
            model=$false;nodes=2;browser='msedge'
        }
        $build|ConvertTo-Json|Set-Content "$dir/build.json"
        $env:M90_BUILD=(Get-FileHash "$dir/build.json").Hash
        $state.build=$env:M90_BUILD
        $state.stage='browser'
        ./script/e2e/run.ps1 -Cluster -Offline -RepairOnly -ReusePackage -UiRoot $ui -MySqlHome $MySqlHome -RedisHome $RedisHome *> target-m90-browser.log
        if(!$?){throw 'Browser replay failed'}
        $state.browserMs=$clock.ElapsedMilliseconds-$state.restoreMs-$state.buildMs
        $reports=@(Get-ChildItem ruoyi-admin/target/e2e/repair-*/playwright.json)
        if($reports.Count -ne 1){throw 'Expected one isolated report'}
        $report=Get-Content -LiteralPath $reports[0].FullName -Raw|ConvertFrom-Json -Depth 100
        $state.stats=$report.stats
        $state.fixture=(Select-String -Path target-m90-browser.log -Pattern '^Fixture package SHA-256 ([A-F0-9]{64})$').Matches[0].Groups[1].Value
        if($build.jar -ne $state.fixture -or $build.jar -ne (Get-FileHash $jar).Hash){throw 'Fixture changed'}
    }finally{Pop-Location}
    $state.stage='source-check'
    Test-RestoredSources verify
    $state.stage='complete'
    $state.status='passed'
}catch{
    $state.status='failed'
    throw
}finally{
    $env:M90_ATTEMPT,$env:M90_BUILD,$env:M90_EVENTS=$original
    $state.elapsedMs=$clock.ElapsedMilliseconds
    $state.finished=[datetime]::UtcNow.ToString('o')
    if(Test-Path "$dir/events.jsonl"){$state.events=(Get-FileHash "$dir/events.jsonl").Hash}
    $state|ConvertTo-Json -Depth 6|Set-Content "$dir/run.json"
    [ordered]@{attempt=$attempt;status=$state.status;receipt=(Get-FileHash "$dir/run.json").Hash}|ConvertTo-Json -Compress|Add-Content "$base/completions.jsonl" -Encoding utf8
    Write-Host "$attempt $($state.status) at $($state.stage)"
}
