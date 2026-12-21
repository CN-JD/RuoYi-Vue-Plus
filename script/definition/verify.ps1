$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    & npm.cmd ci --ignore-scripts --prefer-offline --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Definition dependencies failed ($LASTEXITCODE)" }
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw "Definition checks failed ($LASTEXITCODE)" }
} finally {
    Pop-Location
}
