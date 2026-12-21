-- Optional development data, additional roles are not granted to existing accounts.
START TRANSACTION;
INSERT INTO sys_dept(dept_id,parent_id,ancestors,dept_name,leader)
VALUES (98009,1761000000000000100,'0,1761000000000000100','演示事业部',98009),
       (98008,98009,'0,1761000000000000100,98009','演示业务组',98008);
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password) VALUES
(98007,98008,'erp_contract','业务组申请员',@contract),
(98008,98008,'erp_lead','业务组负责人',@lead),
(98009,98009,'erp_director','事业部负责人',@director);
INSERT INTO sys_role(role_id,role_key,role_name,role_sort,data_scope,status)
VALUES(98007,'app_writer','常规应用申请员',67,'5','0');
INSERT INTO sys_user_role VALUES(98007,98007),(98008,98005),(98009,98005);
INSERT INTO sys_role_menu(role_id,menu_id)
SELECT 98007,menu_id FROM sys_role_menu WHERE role_id=98001 AND menu_id IN
(1761400000000098300,1761400000000098700,1761400000000098702,1761400000000011618,1761400000000011619,1761400000000011632);
COMMIT;
