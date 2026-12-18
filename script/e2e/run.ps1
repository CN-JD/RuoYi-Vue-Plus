param([string]$UiRoot, [string]$MySqlHome, [string]$RedisHome, [switch]$Offline, [switch]$PermissionsOnly, [switch]$MultiBrowser, [switch]$Cluster)
$ErrorActionPreference = 'Stop'
$redisExe = (Resolve-Path (Join-Path $RedisHome 'redis-server.exe')).Path
$mysqlExe = (Resolve-Path (Join-Path $MySqlHome 'bin/mysql.exe')).Path
$javaExe = (Get-Command java.exe).Source
if ($env:JAVA_HOME) { $javaExe = Join-Path $env:JAVA_HOME 'bin/java.exe' }
$playwright = Join-Path $PSScriptRoot 'node_modules/@playwright/test/cli.js'
if (!(Test-Path $playwright)) { throw 'Run npm ci --prefix script/e2e first' }
$build = @('-pl','ruoyi-admin','-am','package','-DskipTests','-Dpilot.classifier=e2e')
if ($Offline) { $build += '-o' }
& ./mvnw.cmd @build
if ($LASTEXITCODE) { throw 'E2E package failed' }
$jar = (Resolve-Path 'ruoyi-admin/target/ruoyi-admin-e2e.jar').Path
$logs = (New-Item -Force -ItemType Directory 'ruoyi-admin/target/e2e').FullName

function Get-FreePort {
    $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $socket.Start()
    try { return $socket.LocalEndpoint.Port } finally { $socket.Stop() }
}

& "$PSScriptRoot/../test-mysql.ps1" -MySqlHome $MySqlHome -Verify {
    param($clientFile)
    $sandbox = Split-Path $clientFile
    $redisProcess = $null
    $backends = @()
    $original = @{}
    try {
        $webPort = Get-FreePort
        do { $redisPort = Get-FreePort } until ($redisPort -ne $webPort)
        do { $uiPort = Get-FreePort } until ($uiPort -notin @($webPort, $redisPort))
        $ports = @($webPort)
        if ($Cluster) {
            do { $second = Get-FreePort } until ($second -notin @($webPort, $redisPort, $uiPort))
            $ports += $second
        }
        $engines = @('chromium')
        if ($MultiBrowser) { $engines = @('webkit','firefox','chromium') }
        $settings = @{
            PILOT_ENGINES = $engines -join ','
            PILOT_SECOND_PORT = $ports[1]
            PILOT_SWITCH = Join-Path $sandbox 'switch-node'
            PILOT_WEB_PORT = $webPort
            PILOT_UI_PORT = $uiPort
            PILOT_UI_ROOT = $UiRoot
            PILOT_UI_LOG = Join-Path $logs 'preview.log'
            PILOT_DIST = Join-Path $sandbox 'dist'
            PILOT_LOGIN_PASSWORD = [guid]::NewGuid().ToString('N').Substring(0,16)
        }
        foreach ($key in $settings.Keys) {
            $original[$key] = [Environment]::GetEnvironmentVariable($key)
            [Environment]::SetEnvironmentVariable($key, $settings[$key])
        }
        $hash = & node --input-type=module -e "import bcrypt from './script/e2e/node_modules/bcryptjs/index.js'; console.log(bcrypt.hashSync(process.env.PILOT_LOGIN_PASSWORD,10))"
        if ($LASTEXITCODE -or !$hash) { throw 'Could not prepare login fixture' }
        $scripts = @('ry_vue.sql','ry_workflow.sql','ry_job.sql','ry_ai.sql')
        $registry = Get-Content -Raw "$PSScriptRoot/../baseline/modules.json" | ConvertFrom-Json
        $scripts += @($registry.migrations | ForEach-Object { "update/$_" })
        $sql = @('CREATE DATABASE pilot CHARACTER SET utf8mb4;', 'USE pilot;')
        foreach ($file in $scripts) { $sql += Get-Content -Raw -Encoding utf8 "script/sql/$file" }
        $sql += "UPDATE sys_user SET password='$hash' WHERE user_name='admin';"
        $sql += Get-Content -Raw -Encoding utf8 "$PSScriptRoot/roles.sql"
        $sql -join [Environment]::NewLine | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4
        if ($LASTEXITCODE) { throw 'Fixture migration failed' }

        $redisPassword = [guid]::NewGuid().ToString('N')
        Set-Content -Encoding ascii "$sandbox/pilot.conf" @("bind 127.0.0.1","port $redisPort","requirepass $redisPassword",'save ""','appendonly no')
        $redisProcess = Start-Process $redisExe -ArgumentList 'pilot.conf' -WorkingDirectory $sandbox -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs/redis.log" -RedirectStandardError "$logs/redis.err"
        $config = @{
            'server.address'='127.0.0.1'
            'server.port'=$webPort
            'spring.profiles.active'='dev'
            'captcha.enable'=$false
            'spring.datasource.dynamic.datasource.master.url'="jdbc:mysql://127.0.0.1:$env:PILOT_MYSQL_PORT/pilot?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=Asia/Shanghai&characterEncoding=utf8"
            'spring.datasource.dynamic.datasource.master.username'='root'
            'spring.datasource.dynamic.datasource.master.password'=$env:PILOT_MYSQL_PASSWORD
            'spring.data.redis.host'='127.0.0.1'
            'spring.data.redis.port'=$redisPort
            'spring.data.redis.password'=$redisPassword
            'snail-job.enabled'=$false
            'snail-ai.enabled'=$false
            'spring.boot.admin.client.enabled'=$false
        }
        foreach ($port in $ports) {
            $config['server.port'] = $port
            $node = if ($port -eq $webPort) { 'A' } else { 'B' }
            $dir = (New-Item -ItemType Directory "$sandbox/node-$node").FullName
            Write-Host "Starting node $node on 127.0.0.1:$port"
            $backends += Start-Process $javaExe -ArgumentList @('-Xmx1024m','-jar',('"' + $jar + '"')) -WorkingDirectory $dir -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs/backend-$node.log" -RedirectStandardError "$logs/backend-$node.err" -Environment @{SPRING_APPLICATION_JSON=($config | ConvertTo-Json -Compress)}
        }
        foreach ($port in $ports) {
            $ready = $false
            for ($i=0; $i -lt 120; $i++) {
                Start-Sleep -Seconds 1
                if ($redisProcess.HasExited -or ($backends.HasExited -contains $true)) { break }
                try {
                    $response = Invoke-RestMethod "http://127.0.0.1:$port/auth/code" -TimeoutSec 2
                    if ($response.code -eq 200) { $ready = $true; break }
                } catch { continue }
            }
            if (!$ready) { throw "Backend or Redis not ready. Check $logs" }
        }
        $specs = @()
        if ($PermissionsOnly) { $specs = @('permissions.spec.mjs','push.spec.mjs') }
        & node $playwright test --config "$PSScriptRoot/playwright.config.mjs" @specs
        if ($LASTEXITCODE) { throw 'Browser tests failed' }
        foreach ($engine in $engines) {
            $code = 'MATRIX_EDIT_' + $engine.ToUpperInvariant()
            $check = @"
SELECT GROUP_CONCAT(user_id ORDER BY user_id) FROM sys_user_group_member WHERE group_code='$code';
SELECT GROUP_CONCAT(field_name ORDER BY field_name) FROM sys_data_change WHERE biz_key='$code' AND actor='pilot_editor';
"@
            $result = @($check | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4 -N -B pilot)
            if ($LASTEXITCODE -or $result.Count -ne 2 -or $result[0] -ne '9302,9303,9304,9305,9306' -or $result[1] -ne '成员 9301') {
                throw "Hidden members or audit diff incorrect: $result"
            }
            Write-Host "MySQL membership and audit checks passed for $engine"
        }
    } finally {
        foreach ($child in ($backends + @($redisProcess))) {
            if ($child -and !$child.HasExited) { $child.Kill($true); $child.WaitForExit() }
        }
        foreach ($key in $original.Keys) { [Environment]::SetEnvironmentVariable($key, $original[$key]) }
    }
}
