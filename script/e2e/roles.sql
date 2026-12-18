-- Loaded only in the disposable pilot database, after the three migrations.
SET @localDept = 1761000000000000101, @childDept = 1761000000000000103, @otherDept = 1761000000000000102;
INSERT INTO sys_role (role_id, role_name, role_key, role_sort, data_scope, status) VALUES
(9201,'业务只读','pilot_reader',10,'3','0'), (9202,'部门维护','pilot_editor',11,'3','0'),
(9203,'独立审计','pilot_audit',12,'1','0'), (9204,'无试点授权','pilot_none',13,'3','0'),
(9211,'全部成员','pilot_all',14,'1','0'), (9212,'自定部门','pilot_custom',15,'2','0'),
(9214,'含下级','pilot_tree',16,'4','0'), (9215,'本人创建','pilot_self',17,'5','0'),
(9216,'下级或本人创建','pilot_union',18,'6','0');

INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password,create_by)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password,u.user_id
FROM sys_role r CROSS JOIN sys_user u WHERE r.role_id BETWEEN 9201 AND 9216 AND u.user_name='admin';
INSERT INTO sys_user_role SELECT role_id,role_id FROM sys_role WHERE role_id BETWEEN 9201 AND 9216;
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password)
SELECT 9205,@localDept,'pilot_multi','只读兼审计',password FROM sys_user WHERE user_name='admin';
INSERT INTO sys_user_role VALUES (9205,9201),(9205,9203);
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password)
SELECT 9206,@localDept,'pilot_combined','部门和自定',password FROM sys_user WHERE user_name='admin';
INSERT INTO sys_user_role VALUES (9206,9202),(9206,9212);
INSERT INTO sys_role_dept VALUES (9212,@otherDept);

INSERT INTO sys_role_menu (role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.role_id IN (9201,9202,9203,9211,9212,9214,9215,9216) AND (
    m.menu_id=1761400000000000001
 OR (r.role_id IN (9201,9202) AND m.perms IN ('system:serial:list','system:category:list','system:userGroup:list'))
 OR (r.role_id=9202 AND m.perms IN ('system:serial:add','system:serial:edit','system:category:add','system:category:edit','system:userGroup:add','system:userGroup:remove'))
 OR (r.role_id=9203 AND (m.menu_id=1761400000000000108 OR m.perms='system:dataChange:list'))
 OR (r.role_id IN (9202,9211,9212,9214,9215,9216) AND m.perms IN ('system:userGroup:list','system:userGroup:edit','system:user:query'))
);

INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,status,create_by) VALUES
(9301,@localDept,'sample_local','部门成员','0',9202),
(9302,@childDept,'sample_child','下级成员','0',9202),
(9303,@otherDept,'sample_other','外部成员','0',9202),
(9304,@otherDept,'sample_self','本人创建','0',9215),
(9305,@otherDept,'sample_union','外部自建','0',9216),
(9306,@localDept,'sample_disabled','停用成员','1',9202);

INSERT INTO sys_serial_rule (code,name,prefix,cycle,width,initial_value,increment_by,enabled)
VALUES ('MATRIX_SERIAL','权限流水号','M','DAY',4,1,1,1);
INSERT INTO sys_category (code,name,kind,sort_num) VALUES ('MATRIX_CATEGORY','权限分类','DOC_MATRIX',1);
INSERT INTO sys_user_group (code,name,enabled) VALUES ('MATRIX_GROUP','范围样本',1),('MATRIX_EDIT_CHROMIUM','差量维护 CHROMIUM',1),('MATRIX_EDIT_FIREFOX','差量维护 FIREFOX',1),('MATRIX_EDIT_WEBKIT','差量维护 WEBKIT',1);
INSERT INTO sys_user_group_member
SELECT g.code,u.user_id FROM sys_user_group g CROSS JOIN sys_user u
WHERE g.code IN ('MATRIX_GROUP','MATRIX_EDIT_CHROMIUM','MATRIX_EDIT_FIREFOX','MATRIX_EDIT_WEBKIT') AND u.user_id BETWEEN 9301 AND 9306;
INSERT INTO sys_data_change(module_key,biz_key,operation,field_name,new_value,actor)
VALUES ('category','MATRIX_CATEGORY','CREATE','名称','权限分类','admin');
