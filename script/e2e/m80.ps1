param([Parameter(Mandatory)]$UiRoot,[Parameter(Mandatory)]$MySqlHome,[Parameter(Mandatory)]$RedisHome,[Parameter(Mandatory)]$OutDir,[switch]$RehearseM81,[switch]$ExpenseM82)
$ErrorActionPreference='Stop'
if($RehearseM81 -and $ExpenseM82){throw 'Select one experiment'}
$sample=if($ExpenseM82){'expense'}else{'visitor'}
$dest=(New-Item -ItemType Directory $OutDir).FullName
$jar='ruoyi-admin/target/verify/ruoyi-admin-e2e.jar'
$edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
function Get-VisitorBuild {
    $model=if($env:M5_GGUF -and (Test-Path -LiteralPath $env:M5_GGUF)){(Get-FileHash $env:M5_GGUF).Hash}
    [ordered]@{jar=(Get-FileHash $jar).Hash;model=$model;edge=(Get-Item $edge).VersionInfo.ProductVersion;
        seed=(Get-FileHash script/e2e/roles.sql).Hash;node=(node -v);mysql=(Split-Path $MySqlHome -Leaf);redis=(Split-Path $RedisHome -Leaf)}
}
node script/e2e/m80-snapshot.mjs $UiRoot "$dest/source.json"
if($LASTEXITCODE){throw 'Source snapshot failed'}
$build=Get-VisitorBuild
$build.source=(Get-FileHash "$dest/source.json").Hash
$build|ConvertTo-Json|Set-Content "$dest/build.json" -Encoding utf8
$original=@($env:M80_BUILD,$env:M80_ROUND,$env:M80_ATTEMPT,$env:M81_VARIANT,$env:M82_EXPENSE)
$failed=0
try {
    $env:M82_EXPENSE=if($ExpenseM82){'1'}else{$null}
    $env:M80_BUILD=(Get-FileHash "$dest/build.json").Hash
    foreach($slot in '1-direct','1-ai','2-ai','2-direct'){
        $ai=$slot.EndsWith('-ai')
        $env:M80_ROUND=$slot.Substring(0,1)
        $env:M81_VARIANT=if($RehearseM81){if($env:M80_ROUND -eq '1'){'A'}else{'B'}}else{$null}
        $env:M80_ATTEMPT=[guid]::NewGuid().ToString('N')
        $src="ruoyi-admin/target/e2e/$sample-$env:M80_ATTEMPT"
        $dir=(New-Item -ItemType Directory "$dest/$slot").FullName
        $state=[ordered]@{slot=$slot;attempt=$env:M80_ATTEMPT;build=$env:M80_BUILD;started=[datetime]::UtcNow.ToString('o');status='running'}
        if($RehearseM81){$state.variant=$env:M81_VARIANT}
        if($ExpenseM82){$state.variant='M82'}
        $state|ConvertTo-Json|Set-Content "$dir/run.json"
        try {
            Write-Host "Starting $slot"
            $selection=if($ExpenseM82){@{ExpenseOnly=$true;ExpenseAI=$ai}}else{@{VisitorOnly=$true;VisitorAI=$ai}}
            & "$PSScriptRoot/run.ps1" -UiRoot $UiRoot -MySqlHome $MySqlHome -RedisHome $RedisHome -Cluster -Offline -ReusePackage @selection
            if(!$?){throw 'Runner failed'}
            $state.status='passed'
        }catch{
            $state.status='failed'
            $state.reason=if(!$build.model -and $ai){'model missing'}else{'fixture or browser error'}
            $failed++
            Write-Warning "$slot failed. See local runner output."
        }finally{
            $state.finished=[datetime]::UtcNow.ToString('o')
            foreach($file in 'events.jsonl','measurement.jsonl','model.log'){
                if(Test-Path "$src/$file"){Copy-Item "$src/$file" $dir}
            }
            if(Test-Path "$src/playwright.json"){
                $state.stats=(Get-Content "$src/playwright.json" -Raw|ConvertFrom-Json -Depth 100).stats
            }
            $state|ConvertTo-Json|Set-Content "$dir/run.json"
        }
    }
    node script/e2e/m80-snapshot.mjs $UiRoot "$dest/end-source.json"
    if($LASTEXITCODE){throw 'Snapshot failed'}
    $end=Get-VisitorBuild
    $end.source=(Get-FileHash "$dest/end-source.json").Hash
    $end|ConvertTo-Json|Set-Content "$dest/end-build.json"
    if((Get-FileHash "$dest/end-build.json").Hash -ne $env:M80_BUILD){throw 'Build changed'}
    if($failed){throw "$failed $sample runs failed"}
}finally{
    $env:M80_BUILD,$env:M80_ROUND,$env:M80_ATTEMPT,$env:M81_VARIANT,$env:M82_EXPENSE=$original
}
