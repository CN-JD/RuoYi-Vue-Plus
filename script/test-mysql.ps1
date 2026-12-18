# Start a disposable local MySQL 8 server for one verification command.
param(
    [Parameter(Mandatory)][string]$MySqlHome,
    [Parameter(Mandatory)][scriptblock]$Verify
)
$ErrorActionPreference = 'Stop'
$server = (Resolve-Path (Join-Path $MySqlHome 'bin/mysqld.exe')).Path
$admin = (Resolve-Path (Join-Path $MySqlHome 'bin/mysqladmin.exe')).Path
$previousPort = $env:PILOT_MYSQL_PORT
$previousPassword = $env:PILOT_MYSQL_PASSWORD
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()

$temp = (Resolve-Path ([IO.Path]::GetTempPath())).Path
$name = 'ruoyi-pilot-' + [guid]::NewGuid().ToString('N')
$work = (New-Item -ItemType Directory -Path (Join-Path $temp $name)).FullName
$auth = Join-Path $work 'startup.sql'
$client = Join-Path $work 'client.ini'
$process = $null
try {
    $env:PILOT_MYSQL_PASSWORD = [guid]::NewGuid().ToString('N')
    $env:PILOT_MYSQL_PORT = [string]$port
    $data = Join-Path $work 'data'
    & $server --no-defaults --initialize-insecure "--datadir=$data" --console
    if ($LASTEXITCODE -ne 0) { throw 'MySQL initialization failed' }
    Set-Content -LiteralPath $auth -Encoding ascii -Value "ALTER USER 'root'@'localhost' IDENTIFIED BY '$env:PILOT_MYSQL_PASSWORD';"
    Set-Content -LiteralPath $client -Encoding ascii -Value @('[client]', 'host=127.0.0.1', "port=$port", 'user=root', "password=$env:PILOT_MYSQL_PASSWORD")
    $arguments = @('--no-defaults', ('--datadir="' + $data + '"'), ('--init-file="' + $auth + '"'),
        '--bind-address=127.0.0.1', "--port=$port", '--mysqlx=OFF', '--console')
    $process = Start-Process -FilePath $server -ArgumentList $arguments -PassThru -WindowStyle Hidden -RedirectStandardError (Join-Path $work 'mysql.log')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($process.HasExited) { break }
        Start-Sleep -Milliseconds 500
        & $admin "--defaults-file=$client" --connect-timeout=1 status *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    }
    if (!$ready) {
        Get-Content (Join-Path $work 'mysql.log') -Tail 10
        throw 'MySQL did not start'
    }
    Write-Host "Testing against isolated MySQL at 127.0.0.1:$port"
    & $Verify $client
} finally {
    $env:PILOT_MYSQL_PASSWORD = $previousPassword
    $env:PILOT_MYSQL_PORT = $previousPort
    if ($process -and !$process.HasExited) {
        & $admin "--defaults-file=$client" shutdown
        if (!$process.WaitForExit(15000)) { $process.Kill(); $process.WaitForExit() }
    }
    $resolved = (Resolve-Path -LiteralPath $work).Path
    if ($resolved -eq (Join-Path $temp $name) -and $name -match '^ruoyi-pilot-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
