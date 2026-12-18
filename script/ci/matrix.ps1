# Install the two isolated test servers into the runner's disposable directory.
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
function Install-PilotArchive([string]$Url, [string]$Digest, [string]$Folder) {
    $zip = Join-Path $Directory "$Folder.zip"
    if (!(Test-Path -LiteralPath $zip)) {
        Invoke-WebRequest -Uri $Url -OutFile $zip -MaximumRetryCount 2
    }
    if ((Get-FileHash -LiteralPath $zip).Hash -ne $Digest) { throw "Archive checksum failed for $Folder" }
    & tar.exe -xf $zip -C $Directory
    if ($LASTEXITCODE) { throw "Cannot extract $Folder" }
    return (Resolve-Path (Join-Path $Directory $Folder)).Path
}
$null = New-Item -ItemType Directory -Force $Directory
$env:PILOT_MYSQL_HOME = Install-PilotArchive 'https://cdn.mysql.com/Downloads/MySQL-8.4/mysql-8.4.10-winx64.zip' '3B950DB31C33FB59252568C012BD9EE5FAC50811E778CA7C8F1A0DC91686CD6F' 'mysql-8.4.10-winx64'
$env:PILOT_REDIS_HOME = Install-PilotArchive 'https://github.com/redis-windows/redis-windows/releases/download/7.4.2/Redis-7.4.2-Windows-x64-msys2.zip' '65C8D2FF57572AFA3CF4634820D4CDB8921E82760B272AD1DD12F38308414A96' 'Redis-7.4.2-Windows-x64-msys2'
