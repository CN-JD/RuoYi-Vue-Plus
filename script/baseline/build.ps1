# A project-local handle serializes the wrapper, annotation processing and packaging.
function Invoke-PilotMaven([string[]]$Parameters, [ValidateSet('verify','daily')][string]$OutputTree='verify') {
    $null = New-Item -Force -ItemType Directory target
    $lock = [IO.File]::Open((Join-Path $PWD 'target/pilot-maven.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    try {
        & ./mvnw.cmd "-Dpilot.output=target/$OutputTree" @Parameters
        if ($LASTEXITCODE) { throw 'Maven verification failed' }
        if ($Parameters -contains 'ruoyi-modules/ruoyi-gen') { return }
        & node script/baseline/converters.mjs "ruoyi-modules/ruoyi-system/target/$OutputTree/classes"
        if ($LASTEXITCODE) { throw 'Converter output mismatch' }
    } finally {
        $lock.Dispose()
    }
}
