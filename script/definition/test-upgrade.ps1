# Run from backend root. Only the temporary MySQL instance provided by test-mysql is used.
param([Parameter(Mandatory)][string]$MySqlHome)
$ErrorActionPreference = 'Stop'
$mysqlExe = Join-Path $MySqlHome 'bin/mysql.exe'
& ./script/test-mysql.ps1 -MySqlHome $MySqlHome -Verify {
    param($clientFile)
    $sql = @('CREATE DATABASE upgrade_trial CHARACTER SET utf8mb4;', 'USE upgrade_trial;')
    $registry = Get-Content -Raw script/baseline/modules.json | ConvertFrom-Json
    foreach ($file in @('ry_vue.sql') + @($registry.migrations | ForEach-Object { "update/$_" })) {
        if ($file -match '005__document_release') {
            $sql += @'
INSERT INTO erp_requisition(id,document_no,applicant_id,applicant_name,dept_id,apply_date,reason,status,version)
VALUES (1,'old1',21,'owner',1,'2026-12-18','use','PENDING',2),(2,'old2',21,'owner',1,'2026-12-18','use','APPROVED',3);
INSERT INTO erp_requisition_item VALUES(1,1,1,'C','A','Old paper','80g','pack',2);
INSERT INTO erp_document_history(id,document_type,document_id,version,action_code,to_status,operator_id,operator_name)
VALUES(1,'requisition',1,2,'SUBMIT','PENDING',21,'owner');
INSERT INTO erp_idempotency(operator_id,operation_code,request_id,request_hash,document_id,result_version)
VALUES(21,'requisition.submit','old-key','abc',1,2);
'@
        }
        $sql += Get-Content -Raw -Encoding utf8 "script/sql/$file"
    }
    $sql += @('CREATE DATABASE fresh_trial CHARACTER SET utf8mb4;', 'USE fresh_trial;')
    foreach ($file in @('ry_vue.sql') + @($registry.install)) {
        $sql += Get-Content -Raw -Encoding utf8 "script/sql/$file"
    }
    # Compare server-normalized DDL, including indexes, constraints and defaults.
    $sql += @'
SET SESSION group_concat_max_len=1048576;
SELECT GROUP_CONCAT(table_name ORDER BY table_name) FROM information_schema.tables
 WHERE table_schema='fresh_trial' AND table_name LIKE 'erp%';
SELECT GROUP_CONCAT(table_name ORDER BY table_name) FROM information_schema.tables
 WHERE table_schema='upgrade_trial' AND table_name LIKE 'erp%';
SELECT GROUP_CONCAT(CONCAT_WS(':',document_type,active_version,revision) ORDER BY document_type) FROM erp_document_release;
SELECT GROUP_CONCAT(CONCAT_WS(':',menu_id,parent_id,menu_name,path,component,perms) ORDER BY menu_id)
 FROM sys_menu WHERE path='erp' OR component LIKE 'erp/%' OR perms LIKE 'erp:%';
USE upgrade_trial;
SELECT GROUP_CONCAT(CONCAT_WS(':',document_type,active_version,revision) ORDER BY document_type) FROM erp_document_release;
SELECT GROUP_CONCAT(CONCAT_WS(':',menu_id,parent_id,menu_name,path,component,perms) ORDER BY menu_id)
 FROM sys_menu WHERE path='erp' OR component LIKE 'erp/%' OR perms LIKE 'erp:%';
SELECT CONCAT_WS('|', GROUP_CONCAT(CONCAT_WS(':',id,status,version,definition_version) ORDER BY id),
 (SELECT specification FROM erp_requisition_item WHERE id=1),
 (SELECT action_code FROM erp_document_history WHERE id=1),
 (SELECT result_version FROM erp_idempotency WHERE request_id='old-key'),
 (SELECT active_version FROM erp_document_release WHERE document_type='requisition'))
FROM erp_requisition;
'@
    $actual = $sql -join [Environment]::NewLine | & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4 -N -B
    if ($LASTEXITCODE -or @($actual)[-1] -ne '1:PENDING:2:1,2:APPROVED:3:1|80g|SUBMIT|2|1') { throw "Upgrade mismatch $actual" }
    if (!$actual[0] -or $actual[0] -ne $actual[1]) { throw "ERP table mismatch $actual" }
    if ($actual.Count -ne 7 -or $actual[2] -cne $actual[4] -or $actual[3] -cne $actual[5]) {
        throw 'ERP release defaults or menu hierarchy differ between installation and upgrade'
    }
    foreach ($table in $actual[0].Split(',')) {
        if ($table -notmatch '^erp_[a-z_]+$') { throw "Unexpected table $table" }
        $ddl = @("SHOW CREATE TABLE fresh_trial.$table; SHOW CREATE TABLE upgrade_trial.$table;" |
            & $mysqlExe "--defaults-file=$clientFile" --default-character-set=utf8mb4 -N -B)
        if ($LASTEXITCODE -or $ddl.Count -ne 2 -or $ddl[0] -cne $ddl[1]) { throw "Schema mismatch $table $ddl" }
    }
    Write-Host 'Pre-existing pending and approved rows retained'
}
