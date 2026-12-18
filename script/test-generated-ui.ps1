# Compile the generated pages against the same Vue declarations and utilities as plus-ui.
param([Parameter(Mandatory)][string]$Ui)
$ErrorActionPreference = 'Stop'
$templates = (Resolve-Path (Join-Path $PSScriptRoot '../ruoyi-modules/ruoyi-gen/target/feature-baseline/feature/vue')).Path
$uiRoot = (Resolve-Path $Ui).Path
$work = Join-Path $uiRoot 'node_modules/.tmp/feature-baseline'
New-Item -ItemType Directory -Force -Path $work | Out-Null
$config = @{
    extends = (Join-Path $uiRoot 'tsconfig.json')
    compilerOptions = @{ paths = @{
        '@/api/system/*' = @("$templates/api/system/*", "$uiRoot/src/api/system/*")
        '@/*' = @("$uiRoot/src/*")
        'vue' = @("$uiRoot/node_modules/vue")
        'vue/*' = @("$uiRoot/node_modules/vue/*")
        'element-plus' = @("$uiRoot/node_modules/element-plus")
    }}
    include = @("$uiRoot/src/**/*.d.ts", "$templates/**/*.ts", "$templates/**/*.vue")
    exclude = @()
}
$project = Join-Path $work 'tsconfig.json'
$config | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $project -Encoding utf8
& (Join-Path $uiRoot 'node_modules/.bin/vue-tsc.cmd') --noEmit -p $project
if ($LASTEXITCODE -ne 0) { throw 'Generated Vue type check failed' }
