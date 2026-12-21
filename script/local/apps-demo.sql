-- For the P0 local demo only. @designer is a fresh BCrypt hash.
START TRANSACTION;
INSERT INTO sys_role(role_id,role_key,role_name,role_sort,data_scope,status)
VALUES (98004,'app_designer','应用设计员',64,'3','0');
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password)
SELECT 98004,dept_id,'erp_design','应用设计员',@designer FROM sys_user WHERE user_id=98001;
INSERT INTO sys_user_role VALUES (98004,98004);
INSERT INTO sys_role_menu(role_id,menu_id) VALUES
(98004,1761400000000098300),(98004,1761400000000098700),(98004,1761400000000098701),
(98001,1761400000000098700),(98001,1761400000000098702),
(98002,1761400000000098700),(98002,1761400000000098703),
(98003,1761400000000098700);
COMMIT;
