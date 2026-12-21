param([Parameter(Mandatory)] [string]$MySqlHome)
$ErrorActionPreference='Stop'
./script/test-mysql.ps1 -MySqlHome $MySqlHome -Verify {
    param($client)
    $files=@('ry_vue.sql','ry_workflow.sql','ry_job.sql','ry_ai.sql')+(Get-Content script/baseline/modules.json -Raw|ConvertFrom-Json).install
    $index=[array]::IndexOf($files,'update/V20261221_013__repair_policy.sql')
    if($index -lt 1 -or $files[$index-1] -ne 'update/V20261221_012__equipment_repair.sql'){throw 'Unexpected migration order'}
    $sql=@('CREATE DATABASE pilot CHARACTER SET utf8mb4;', 'USE pilot;')
    foreach($file in $files[0..($index-1)]){$sql+=Get-Content "script/sql/$file" -Raw}
    $sql+=@"
INSERT INTO biz_application(code,active_version) VALUES('legacy',1);
INSERT INTO biz_release(code,version,definition,published_by) VALUES('legacy',1,'{}','check');
INSERT INTO biz_request(id,code,release_version,applicant_id,applicant_name,form_data,state,revision)
VALUES(111,'legacy',1,1,'check','{}','APPROVED',2);
INSERT INTO erp_repair_binding VALUES('legacy','device','fault');
INSERT INTO erp_repair_release VALUES('legacy',1,'device','fault');
INSERT INTO erp_repair_device VALUES('EQ-01',2,111);
INSERT INTO erp_repair_job VALUES(111,'EQ-01','noise',2,'VERIFY',3);
INSERT INTO erp_repair_event(request_id,revision,action_code,actor_id,note)
VALUES(111,1,'open',3,''),(111,2,'claim',2,''),(111,3,'finish',2,'ok');
"@
    $cli=@("--defaults-file=$client",'--default-character-set=utf8mb4','-N','-B')
    $sql -join [Environment]::NewLine | & "$MySqlHome/bin/mysql.exe" @cli
    if($LASTEXITCODE){throw '012 fixture failed'}
    $migration=Get-Content "script/sql/$($files[$index])" -Raw
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $migration | & "$MySqlHome/bin/mysql.exe" @cli pilot
    if($LASTEXITCODE){throw '013 migration failed'}
    $clock.Stop()
    $actual=@"
SELECT CONCAT(b.policy_version,':',p.policy_version,':',d.active_request,':',j.state,':',j.revision,':',
  (SELECT GROUP_CONCAT(action_code ORDER BY revision) FROM erp_repair_event WHERE request_id=111),':',
  (SELECT note FROM erp_repair_event WHERE request_id=111 AND revision=3),':',
  (SELECT COUNT(*) FROM sys_role_menu WHERE menu_id=1761400000000098705))
FROM erp_repair_binding b JOIN erp_repair_release p ON b.code=p.code
JOIN biz_request r ON r.code=p.code AND r.release_version=p.version
JOIN erp_repair_job j ON j.request_id=r.id JOIN erp_repair_device d ON d.device=j.device;
"@ | & "$MySqlHome/bin/mysql.exe" @cli pilot
    if($LASTEXITCODE -or $actual -ne '1:1:111:VERIFY:3:open,claim,finish:ok:0'){throw "Upgrade mismatch $actual"}
    Write-Host "012 to 013 in $($clock.ElapsedMilliseconds) ms including MySQL client startup. $actual"
}
