param([string]$UiRoot, [string]$MySqlHome, [string]$RedisHome, [switch]$Offline, [switch]$PermissionsOnly, [switch]$MultiBrowser, [switch]$Cluster, [switch]$ReusePackage, [switch]$DocumentsOnly, [switch]$ApprovalsOnly, [switch]$ApplicationsOnly, [ValidateRange(1,2)][int]$BrowserWorkers=1, [switch]$VisitorOnly, [switch]$VisitorAI, [switch]$ExpenseOnly, [switch]$ExpenseAI, [switch]$PurchaseOnly, [switch]$PurchaseAI, [switch]$ChangesOnly, [switch]$RepairOnly, [switch]$RepairChangesOnly)
$ErrorActionPreference = 'Stop'
if ($PurchaseAI) { $PurchaseOnly=$true }
if ($ChangesOnly -and (!$Cluster -or $PurchaseOnly -or $ExpenseOnly -or $ExpenseAI -or $VisitorOnly -or $VisitorAI)) { throw 'Changes require an isolated cluster.' }
if ($PurchaseOnly -and !$Cluster) { throw 'Purchase requires two nodes' }
if ($ExpenseAI) { $ExpenseOnly=$true }
if ($VisitorAI) { $VisitorOnly=$true }
$useModel=$VisitorAI -or $ExpenseAI -or $PurchaseAI
if ($useModel) {
    if (!$env:M5_GGUF -or !$env:M5_WLLAMA) { throw 'Set M5_GGUF and M5_WLLAMA for local model testing.' }
}
if (($ExpenseOnly -and $VisitorOnly) -or ($PurchaseOnly -and ($VisitorOnly -or $ExpenseOnly))) { throw 'Select a single M7 experiment.' }
if (($RepairOnly -or $RepairChangesOnly) -and (($RepairOnly -and $RepairChangesOnly) -or !$Cluster -or $ChangesOnly -or $ExpenseOnly -or $PurchaseOnly -or $VisitorOnly)) { throw 'Repair requires an isolated cluster.' }
$experiment = if ($RepairChangesOnly) { 'repair-changes' } elseif ($RepairOnly) { 'repair' } elseif ($ChangesOnly) { 'changes' } elseif ($PurchaseOnly) { 'purchase' } elseif ($ExpenseOnly) { 'expense' } elseif ($VisitorOnly) { 'visitor' }
if ($experiment -and ($PermissionsOnly -or $DocumentsOnly -or $ApprovalsOnly -or $ApplicationsOnly -or $MultiBrowser -or $BrowserWorkers -ne 1)) {
    throw 'M7 measurements require one isolated worker and no other selection.'
}
if ($BrowserWorkers -gt 1 -and (!$Cluster -or $MultiBrowser)) { throw 'Parallel workers require one browser with two nodes.' }
$redisExe = (Resolve-Path (Join-Path $RedisHome 'redis-server.exe')).Path
$mysqlExe = (Resolve-Path (Join-Path $MySqlHome 'bin/mysql.exe')).Path
$javaExe = (Get-Command java.exe).Source
if ($env:JAVA_HOME) { $javaExe = Join-Path $env:JAVA_HOME 'bin/java.exe' }
$playwright = Join-Path $PSScriptRoot 'node_modules/@playwright/test/cli.js'
if (!(Test-Path $playwright)) { throw 'Run npm ci --prefix script/e2e first' }
$build = @('-pl','ruoyi-admin','-am','package','-DskipTests','-Dpilot.classifier=e2e')
if ($Offline) { $build += '-o' }
if (!$ReusePackage) {
    . ./script/baseline/build.ps1
    Invoke-PilotMaven $build
}
$jar = (Resolve-Path 'ruoyi-admin/target/verify/ruoyi-admin-e2e.jar').Path
$logs = (New-Item -Force -ItemType Directory 'ruoyi-admin/target/e2e').FullName
if (($experiment -eq 'visitor' -or ($experiment -eq 'expense' -and $env:M82_EXPENSE)) -and $env:M80_ATTEMPT -match '^[a-f0-9]{32}$') {
    $logs = (New-Item -ItemType Directory "$logs/$experiment-$env:M80_ATTEMPT").FullName
} elseif ($experiment) { $logs = (New-Item -ItemType Directory "$logs/$experiment-$([guid]::NewGuid().ToString('N'))").FullName }

$reserved = [Collections.Generic.HashSet[int]]::new()
function Get-FreePort {
    # Keep delayed JVM/preview binds outside Windows' default dynamic client range.
    for ($attempt=0; $attempt -lt 32; $attempt++) {
        $port = Get-Random -Minimum 20000 -Maximum 49000
        $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
        try {
            $socket.Start()
            if ($reserved.Add($port)) { return $port }
        } catch [Net.Sockets.SocketException] {
            continue
        } finally { $socket.Stop() }
    }
    throw 'No free loopback port available for browser tests'
}

function Get-BrowserSpecs($suites) {
    foreach ($suite in $suites) {
        $suite.specs
        if ($suite.suites) { Get-BrowserSpecs $suite.suites }
    }
}

$fixtures = [Collections.Generic.List[object]]::new()
$rootLogs = $logs
$jarHash = (Get-FileHash -LiteralPath $jar).Hash
$password = [guid]::NewGuid().ToString('N').Substring(0,16)
$runFixture = {
    param($clientFile)
    $sandbox = Split-Path $clientFile
    # Lazy class loading must not see a later Maven build replace the running archive.
    $fixtureJar = Join-Path $sandbox 'ruoyi-admin-e2e.jar'
    Copy-Item -LiteralPath $jar -Destination $fixtureJar
    if ((Get-FileHash -LiteralPath $fixtureJar).Hash -ne $jarHash) {
        throw 'The backend package changed while starting the browser fixtures.'
    }
    Write-Host "Fixture package SHA-256 $jarHash"
    if ($BrowserWorkers -gt 1) {
        $logs = (New-Item -Force -ItemType Directory "$rootLogs/worker-$($fixtures.Count)").FullName
    }
    $modelProcess = $null
    $redisProcess = $null
    $backends = @()
    $original = @{}
    try {
        $webPort = Get-FreePort
        $redisPort = Get-FreePort
        $uiPort = Get-FreePort
        $ports = @($webPort)
        if ($Cluster) {
            $ports += Get-FreePort
        }
        $engines = @('chromium')
        if ($MultiBrowser) { $engines = @('webkit','firefox','chromium') }
        $settings = @{
            PILOT_ENGINES = $engines -join ','
            PILOT_FIXTURE_MYSQL = $mysqlExe
            PILOT_FIXTURE_CONFIG = $clientFile
            PILOT_SECOND_PORT = $ports[1]
            PILOT_SWITCH = Join-Path $sandbox 'switch-node'
            PILOT_WEB_PORT = $webPort
            PILOT_UI_PORT = $uiPort
            PILOT_UI_ROOT = $UiRoot
            PILOT_REPORT = Join-Path $rootLogs 'playwright.json'
            PILOT_UI_LOG = Join-Path $logs 'preview.log'
            PILOT_DIST = Join-Path $sandbox 'dist'
            PILOT_LOGIN_PASSWORD = $password
            PILOT_VISITOR_AI = if ($useModel) { "1" } else { $null }
            PILOT_WORKERS = $null
            PILOT_M7_CASE = $experiment
            PILOT_VISITOR = if ($experiment) { $logs } else { $null }
        }
        foreach ($key in $settings.Keys) {
            $original[$key] = [Environment]::GetEnvironmentVariable($key)
            [Environment]::SetEnvironmentVariable($key, $settings[$key])
        }
        $hash = & node --input-type=module -e "import bcrypt from './script/e2e/node_modules/bcryptjs/index.js'; console.log(bcrypt.hashSync(process.env.PILOT_LOGIN_PASSWORD,10))"
        if ($LASTEXITCODE -or !$hash) { throw 'Could not prepare login fixture' }
        $scripts = @('ry_vue.sql','ry_workflow.sql','ry_job.sql','ry_ai.sql')
        $registry = Get-Content -Raw "$PSScriptRoot/../baseline/modules.json" | ConvertFrom-Json
        $scripts += @($registry.install)
        $scripts += 'workflow/approval.sql'
        foreach ($item in $registry.modules) {
            if ($item.template -eq 'document') { $scripts += "workflow/$($item.key).sql" }
        }
        $sql = @('CREATE DATABASE pilot CHARACTER SET utf8mb4;', 'USE pilot;')
        foreach ($file in $scripts) { $sql += Get-Content -Raw -Encoding utf8 "script/sql/$file" }
        $sql += "UPDATE sys_user SET password='$hash' WHERE user_name='admin';"
        $sql += Get-Content -Raw -Encoding utf8 "$PSScriptRoot/roles.sql"
        if ($RepairOnly -or $RepairChangesOnly) { $sql += "INSERT INTO sys_role_menu(role_id,menu_id) VALUES (9814,1761400000000098704);" }
        $sql -join [Environment]::NewLine | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4
        if ($LASTEXITCODE) { throw 'Fixture migration failed' }

        $redisPassword = [guid]::NewGuid().ToString('N')
        Set-Content -Encoding ascii "$sandbox/pilot.conf" @("bind 127.0.0.1","port $redisPort","requirepass $redisPassword",'save ""','appendonly no')
        $redisProcess = Start-Process $redisExe -ArgumentList 'pilot.conf' -WorkingDirectory $sandbox -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs/redis.log" -RedirectStandardError "$logs/redis.err"
        $config = @{
            'server.address'='127.0.0.1'
            'server.port'=$webPort
            'spring.profiles.active'='dev'
            'erp.requisition.assistant.enabled'='true'
            'erp.requisition.assistant.users'=''
            'ai.extraction.enabled'='false'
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
        if ($useModel) {
            $portModel=Get-FreePort
            $secret=[guid]::NewGuid().ToString('N')
            $config['ai.app-design.port']=$portModel
            $config['ai.app-design.key']=$secret
            $modelProcess=Start-Process (Get-Command node.exe).Source -ArgumentList 'script/definition/creation/application-server.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs/model.log" -RedirectStandardError "$logs/model.err" -Environment @{M71_PORT="$portModel";M71_KEY=$secret;M71_STOP_AFTER=if ($ExpenseAI -or $PurchaseAI) { '1' } else { '2' }}
        }
        foreach ($port in $ports) {
            $config['server.port'] = $port
            $node = if ($port -eq $webPort) { 'A' } else { 'B' }
            # Same-host JVMs can derive identical Snowflake worker IDs from their PIDs.
            $config['ruoyi.snowflake.node-id'] = if ($node -eq 'A') { 1 } else { 2 }
            $dir = (New-Item -ItemType Directory "$sandbox/node-$node").FullName
            Write-Host "Starting node $node on 127.0.0.1:$port"
            $backends += Start-Process $javaExe -ArgumentList @('-Xmx1024m','-jar',('"' + $fixtureJar + '"')) -WorkingDirectory $dir -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs/backend-$node.log" -RedirectStandardError "$logs/backend-$node.err" -Environment @{SPRING_APPLICATION_JSON=($config | ConvertTo-Json -Compress)}
        }
        $fixtures.Add(@{ Ports=$ports; Backends=$backends; Redis=$redisProcess; Settings=$settings })
        # Nest disposable lifetimes so all workers stay alive until database checks finish.
        if ($fixtures.Count -lt $BrowserWorkers) {
            & "$PSScriptRoot/../test-mysql.ps1" -MySqlHome $MySqlHome -Verify $runFixture
            return
        }
        foreach ($fixture in $fixtures) {
            foreach ($port in $fixture.Ports) {
                $ready = $false
                for ($i=0; $i -lt 120; $i++) {
                    Start-Sleep -Seconds 1
                    if ($fixture.Redis.HasExited -or ($fixture.Backends.HasExited -contains $true)) { break }
                    try {
                        $response = Invoke-RestMethod "http://127.0.0.1:$port/auth/code" -TimeoutSec 2
                        if ($response.code -eq 200) { $ready = $true; break }
                    } catch { continue }
                }
                if (!$ready) { throw "Backend or Redis not ready. Check $rootLogs for port $port" }
            }
        }
        $specs = @()
        if ($DocumentsOnly) {
            $specs = @('approval.spec.mjs','loan-approval.spec.mjs')
            foreach ($item in $registry.modules) {
                if ($item.template -eq 'document') { $specs += "$($item.key).spec.mjs" }
            }
        }
        if ($ApprovalsOnly) { $specs = @('approval.spec.mjs','loan-approval.spec.mjs') }
        if ($ApplicationsOnly) { $specs = @('apps.spec.mjs','routes.spec.mjs','canvas.spec.mjs') }
        if ($PermissionsOnly) { $specs = @('permissions.spec.mjs','push.spec.mjs') }
        if ($BrowserWorkers -gt 1) {
            # Discover the serial selection without opening a second browser.
            $plan = & node $playwright test --config "$PSScriptRoot/playwright.config.mjs" @specs --list --reporter=json
            if ($LASTEXITCODE) { throw 'Cannot enumerate browser cases' }
            $planned = @(Get-BrowserSpecs ($plan | ConvertFrom-Json -Depth 100).suites)
            $env:PILOT_WORKERS = ConvertTo-Json -InputObject @($fixtures | ForEach-Object {
                $cfg = $_.Settings
                @{
                    PILOT_FIXTURE_CONFIG = $cfg.PILOT_FIXTURE_CONFIG
                    PILOT_WEB_PORT = $cfg.PILOT_WEB_PORT
                    PILOT_SECOND_PORT = $cfg.PILOT_SECOND_PORT
                    PILOT_SWITCH = $cfg.PILOT_SWITCH
                    PILOT_UI_PORT = $cfg.PILOT_UI_PORT
                }
            }) -Compress
        }
        Write-Host "Browser coverage: $($engines -join ', '), workers: $BrowserWorkers, nodes per worker: $($ports.Count)"
        & node $playwright test --config "$PSScriptRoot/playwright.config.mjs" @specs
        if ($LASTEXITCODE) { throw 'Browser tests failed' }
        if ($useModel -and (!$modelProcess.HasExited -or $modelProcess.ExitCode -ne 0 -or !(Select-String -Quiet -Path "$logs/model.log" -Pattern 'Model stopped'))) {
            throw 'Local model did not shut down after the expected proposals'
        }
        $report = Get-Content "$rootLogs/playwright.json" -Raw | ConvertFrom-Json -Depth 100
        $stats = $report.stats
        if (!$stats.expected -or $stats.skipped -or $stats.flaky -or $stats.unexpected) {
            throw "Incomplete browser regression: $stats"
        }
        if ($BrowserWorkers -gt 1) {
            $actual = @(Get-BrowserSpecs $report.suites)
            if ($planned.Count -ne $stats.expected -or (Compare-Object $planned.id $actual.id)) {
                throw 'Parallel execution differs from serial test selection'
            }
            Write-Host "Matched all $($planned.Count) serial browser cases"
        }
        # Resolve the database from the actual Playwright assignment, never from test order.
        function Get-FixtureClient($file) {
            $suite = $report.suites | Where-Object file -eq $file
            $indices = @((Get-BrowserSpecs $suite).tests.results.parallelIndex | Sort-Object -Unique)
            if ($indices.Count -ne 1 -or $null -eq $indices[0] -or $indices[0] -ge $fixtures.Count) {
                throw "Missing or split database fixture for $file"
            }
            return $fixtures[$indices[0]].Settings.PILOT_FIXTURE_CONFIG
        }
        foreach ($engine in $engines) {
            if ($ApprovalsOnly -or $ApplicationsOnly -or $experiment) { continue }
            if (!$PermissionsOnly) {
                $clientFile = Get-FixtureClient 'requisition.spec.mjs'
                $documentCheck = @"
SELECT CONCAT(r.status,':',r.version,':',COUNT(i.id),':',MAX(i.quantity),':',
  (SELECT COUNT(*) FROM erp_document_history h WHERE h.document_type='requisition' AND h.document_id=r.id),':',
  (SELECT COUNT(*) FROM erp_idempotency k WHERE k.document_id=r.id),':',
  EXISTS(SELECT 1 FROM sys_data_change c WHERE c.module_key='requisition' AND c.biz_key=r.document_no AND c.field_name='status' AND c.new_value=r.status))
FROM erp_requisition r JOIN erp_requisition_item i ON r.id=i.requisition_id
WHERE r.reason IN ('培训-$engine','用品-$engine','重试-$engine','竞争-$engine')
GROUP BY r.id,r.status,r.version,r.document_no ORDER BY r.status,r.version;
"@
                $actual = @($documentCheck | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4 -N -B pilot)
                if ($LASTEXITCODE -or ($actual -join ',') -ne 'APPROVED:3:2:12:3:3:1,APPROVED:8:1:8:8:8:1,DRAFT:2:1:6:2:2:1,VOIDED:2:1:1:2:2:1') {
                    throw "ERP documents, history, audit or idempotency mismatch for $engine - $actual"
                }
                Write-Host "MySQL ERP checks passed for $engine"
            }
            if ($DocumentsOnly) { continue }
            $clientFile = Get-FixtureClient 'permissions.spec.mjs'
            $code = 'MATRIX_EDIT_' + $engine.ToUpperInvariant()
            $check = @"
SELECT GROUP_CONCAT(user_id ORDER BY user_id) FROM sys_user_group_member WHERE group_code='$code';
SELECT HEX(CONVERT(GROUP_CONCAT(field_name ORDER BY field_name) USING utf8mb4)) FROM sys_data_change WHERE biz_key='$code' AND actor='pilot_editor';
"@
            $result = @($check | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4 -N -B pilot)
            # mysql.exe emits UTF-8 even when a detached PowerShell host decodes native output using a legacy code page.
            $expectedField = [Convert]::ToHexString([Text.Encoding]::UTF8.GetBytes('成员 9301'))
            if ($LASTEXITCODE -or $result.Count -ne 2 -or $result[0] -ne '9302,9303,9304,9305,9306' -or $result[1] -ne $expectedField) {
                throw "Hidden members or audit diff incorrect: $result"
            }
            Write-Host "MySQL membership and audit checks passed for $engine"
        }
    } finally {
        foreach ($child in ($backends + @($redisProcess,$modelProcess))) {
            if ($child -and !$child.HasExited) { $child.Kill($true); $child.WaitForExit() }
        }
        foreach ($key in $original.Keys) { [Environment]::SetEnvironmentVariable($key, $original[$key]) }
    }
}

& "$PSScriptRoot/../test-mysql.ps1" -MySqlHome $MySqlHome -Verify $runFixture
