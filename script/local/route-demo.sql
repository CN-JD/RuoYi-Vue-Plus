-- Local P1 demo only. Supply two independent bcrypt hashes in this session.
START TRANSACTION;
INSERT INTO sys_role(role_id,role_key,role_name,role_sort,data_scope,status)
VALUES (98005,'app_review','常规应用审批员',65,'5','0');
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password)
SELECT 98005,dept_id,'erp_legal','法务审核员',@legal FROM sys_user WHERE user_id=98001
UNION ALL SELECT 98006,dept_id,'erp_finance','财务审核员',@finance FROM sys_user WHERE user_id=98001;
INSERT INTO sys_user_role VALUES (98005,98005),(98006,98005);
INSERT INTO sys_role_menu(role_id,menu_id)
SELECT 98005,menu_id FROM sys_role_menu WHERE role_id=98002 AND menu_id IN
(1761400000000098300,1761400000000098700,1761400000000098703,1761400000000011618,1761400000000011619,1761400000000011632);
COMMIT;
