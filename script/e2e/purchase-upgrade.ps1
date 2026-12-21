param($MySqlHome)
$ErrorActionPreference='Stop'
./script/test-mysql.ps1 -MySqlHome $MySqlHome -Verify {
    param($client)
    $files=@('ry_vue.sql','ry_workflow.sql','ry_job.sql','ry_ai.sql')+(Get-Content script/baseline/modules.json -Raw|ConvertFrom-Json).install
    $index=[array]::IndexOf($files,'update/V20261221_011__purchase_budget.sql')
    if($index -lt 1 -or $files[$index-1] -ne 'update/V20261220_010__request_route.sql'){throw 'Unexpected migration order'}
    $sql=@('CREATE DATABASE pilot CHARACTER SET utf8mb4;', 'USE pilot;')
    foreach($file in $files[0..($index-1)]){$sql+=Get-Content "script/sql/$file" -Raw}
    $sql+="INSERT INTO biz_application(code,active_version) VALUES('legacy',1); INSERT INTO biz_release(code,version,definition,published_by) VALUES('legacy',1,'{}','check'); INSERT INTO biz_request(id,code,release_version,applicant_id,applicant_name,form_data,state,revision) VALUES(111,'legacy',1,1,'check','{}','PENDING',1);"
    $sql+=Get-Content "script/sql/$($files[$index])" -Raw
    $sql+="SELECT CONCAT(state,':',revision,':',(SELECT COUNT(*) FROM erp_purchase_budget),':',(SELECT COUNT(*) FROM erp_purchase_release)) FROM biz_request WHERE id=111;"
    $result=$sql -join [Environment]::NewLine | & "$MySqlHome/bin/mysql.exe" "--defaults-file=$client" --default-character-set=utf8mb4 -N -B
    if($LASTEXITCODE -or @($result)[-1] -ne 'PENDING:1:0:0'){throw "Migration mismatch $result"}
    Write-Host '010 to 011 existing pending request preserved, no implicit binding'
}
