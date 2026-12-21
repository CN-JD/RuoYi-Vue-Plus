# Resume the provisioned local demo. No initialization or data reset.
param([string]$JavaHome = $env:JAVA_HOME)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$ui = (Resolve-Path "$root/../plus-ui").Path
$instance = "$root/target/local-dev"
$tools = "$root/ruoyi-admin/target/ci-servers-v12"
$mysql = "$tools/mysql-8.4.10-winx64"
$redis = "$tools/Redis-7.4.2-Windows-x64-msys2"
$logs = "$instance/logs"

function Test-LocalPort([int]$Port) {
    $socket = [Net.Sockets.TcpClient]::new()
    try { $socket.Connect('127.0.0.1', $Port); return $true }
    catch { return $false }
    finally { $socket.Dispose() }
}

function Start-LocalComponent($Name, $Port, $Executable, $Parameters, $Folder) {
    if (Test-LocalPort $Port) { Write-Host "$Name already listening on $Port"; return }
    $options = @{
        FilePath = $Executable
        WorkingDirectory = $Folder
        ArgumentList = $Parameters
        WindowStyle = 'Hidden'
        RedirectStandardOutput = "$logs/$Name.stdout.log"
        RedirectStandardError = "$logs/$Name.stderr.log"
    }
    $process = Start-Process @options -PassThru
    for ($n=0; $n -lt 120; $n++) {
        if ($process.HasExited) { throw "$Name exited. Check $logs" }
        if (Test-LocalPort $Port) { Write-Host "$Name started on $Port"; return }
        Start-Sleep -Seconds 1
    }
    throw "$Name startup timeout. Check $logs"
}

if (!(Test-Path "$instance/mysql-data/auto.cnf") -or !(Test-Path "$instance/redis.conf")) {
    throw 'Existing database files required. Check target/local-dev.'
}
[void](New-Item -ItemType Directory -Force $logs)
Start-LocalComponent 'database' 3306 "$mysql/bin/mysqld.exe" @(
    '--no-defaults', ('--basedir="' + $mysql + '"'), ('--datadir="' + $instance + '/mysql-data"'),
    '--bind-address=127.0.0.1','--port=3306','--mysqlx=OFF','--character-set-server=utf8mb4',
    '--collation-server=utf8mb4_general_ci',('--log-error="' + $logs + '/mysql-error.log"'),'--console'
) $instance
Start-LocalComponent 'cache' 6379 "$redis/redis-server.exe" @('./redis.conf') $instance
$java = if ($JavaHome) { "$JavaHome/bin/java.exe" } else { (Get-Command java.exe).Source }
Start-LocalComponent 'application' 8080 $java @('-Xms256m','-Xmx1024m','-Duser.timezone=Asia/Shanghai','-jar','ruoyi-admin/target/ruoyi-local.jar') $root
Start-LocalComponent 'frontend' 80 (Get-Command node.exe).Source @('node_modules/vite/bin/vite.js','serve','--mode','development','--host','127.0.0.1','--strictPort') $ui
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
        $code = Invoke-RestMethod 'http://localhost/dev-api/auth/code' -TimeoutSec 5
        if ($code.code -eq 200 -and $code.data) { break }
    } catch {
        if ($attempt -eq 29) { throw }
    }
    Start-Sleep -Seconds 1
}
if ($attempt -eq 30) { throw 'Login API not ready' }
Write-Host 'http://localhost/ is ready'
