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

-- Dedicated accounts keep the original four permission matrices unchanged.
INSERT INTO sys_role (role_id,role_name,role_key,role_sort,data_scope,status) VALUES
(9401,'领用申请人','pilot_applicant',31,'5','0'),
(9402,'领用审批人','pilot_approver',32,'3','0'),
(9403,'领用审计','pilot_observer',33,'1','0');
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password,create_by)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password,u.user_id
FROM sys_role r CROSS JOIN sys_user u WHERE r.role_id BETWEEN 9401 AND 9403 AND u.user_name='admin';
INSERT INTO sys_user_role VALUES (9401,9401),(9402,9402),(9403,9403);
INSERT INTO sys_role_menu (role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_id BETWEEN 9401 AND 9403 AND (
 m.menu_id IN (1761400000000098300,1761400000000011618,1761400000000011619,1761400000000011632) OR m.perms IN ('erp:requisition:list','erp:requisition:query','erp:requisition:history')
 OR (r.role_id=9401 AND m.perms IN ('erp:requisition:add','erp:requisition:edit','erp:requisition:submit','erp:requisition:withdraw','erp:requisition:void'))
 OR (r.role_id=9402 AND m.perms IN ('erp:requisition:approve','erp:requisition:reject'))
 OR (r.role_id=9403 AND m.perms='erp:requisition:audit'));
INSERT INTO sys_user_group_member VALUES ('ERP_APPROVER',9402);

INSERT INTO sys_role (role_id,role_name,role_key,role_sort,data_scope,status) VALUES
(9501,'借用申请','pilot_borrower',41,'5','0'),
(9502,'借用审批','pilot_reviewer',42,'1','0'),
(9503,'设备保管','pilot_keeper',43,'1','0');
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password,create_by)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password,u.user_id
FROM sys_role r CROSS JOIN sys_user u WHERE r.role_id BETWEEN 9501 AND 9503 AND u.user_name='admin';
INSERT INTO sys_user_role VALUES (9501,9501),(9502,9502),(9503,9503);
INSERT INTO sys_role_menu (role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_id BETWEEN 9501 AND 9503 AND (
 m.menu_id IN (1761400000000098300,1761400000000011618,1761400000000011619,1761400000000011632) OR m.perms IN ('erp:loan:list','erp:loan:query','erp:loan:history')
 OR (r.role_id=9501 AND m.perms IN ('erp:loan:add','erp:loan:edit','erp:loan:submit'))
 OR (r.role_id=9502 AND m.perms IN ('erp:loan:approve','erp:loan:reject'))
 OR (r.role_id=9503 AND m.perms IN ('erp:loan:issue','erp:loan:receive')));
INSERT INTO sys_user_group_member VALUES ('LOAN_REVIEWER',9502),('LOAN_CUSTODIAN',9503);

INSERT INTO sys_role (role_id,role_name,role_key,role_sort,data_scope,status) VALUES
(9601,'预约申请','pilot_host',41,'5','0'),
(9602,'预约审批','pilot_scheduler',42,'1','0');
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password,create_by)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password,u.user_id
FROM sys_role r CROSS JOIN sys_user u WHERE r.role_id BETWEEN 9601 AND 9602 AND u.user_name='admin';
INSERT INTO sys_user_role VALUES (9601,9601),(9602,9602);
INSERT INTO sys_role_menu (role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_id BETWEEN 9601 AND 9602 AND (
 m.menu_id IN (1761400000000098300,1761400000000011618,1761400000000011619,1761400000000011632) OR m.perms IN ('erp:booking:list','erp:booking:query','erp:booking:history')
 OR (r.role_id=9601 AND m.perms IN ('erp:booking:add','erp:booking:edit','erp:booking:submit','erp:booking:cancel'))
 OR (r.role_id=9602 AND m.perms IN ('erp:booking:approve','erp:booking:reject')));
INSERT INTO sys_user_group_member VALUES ('BOOKING_REVIEWER',9602);
INSERT INTO erp_room (room_code,room_name) VALUES ('A','小会议室'),('B','大会议室'),('C','培训室');

INSERT INTO sys_role (role_id,role_name,role_key,role_sort,data_scope,status) VALUES
(9701,'盘点申请','pilot_counter',41,'5','0'),
(9702,'盘点审批','pilot_checker',42,'1','0');
INSERT INTO sys_user (user_id,dept_id,user_name,nick_name,password,create_by)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password,u.user_id
FROM sys_role r CROSS JOIN sys_user u WHERE r.role_id BETWEEN 9701 AND 9702 AND u.user_name='admin';
INSERT INTO sys_user_role VALUES (9701,9701),(9702,9702);
INSERT INTO sys_role_menu (role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_id BETWEEN 9701 AND 9702 AND (
 m.menu_id IN (1761400000000098300,1761400000000011618,1761400000000011619,1761400000000011632) OR m.perms IN ('erp:stocktake:list','erp:stocktake:query','erp:stocktake:history')
 OR (r.role_id=9701 AND m.perms IN ('erp:stocktake:add','erp:stocktake:edit','erp:stocktake:submit'))
 OR (r.role_id=9702 AND m.perms IN ('erp:stocktake:approve','erp:stocktake:reject')));
INSERT INTO sys_user_group_member VALUES ('STOCKTAKE_REVIEWER',9702);
INSERT INTO erp_stock (sku_code,sku_name,quantity) VALUES ('A','打印纸',20),('B','墨盒',10);

-- Application center fixtures remain separate from the four business-specific reviewer groups.
INSERT INTO sys_role(role_id,role_key,role_name,role_sort,data_scope,status) VALUES
(9811,'pilot_designer','应用设计',71,'5','0'),(9812,'pilot_writer','应用申请',72,'5','0'),(9813,'pilot_signer','应用审批',73,'5','0'),(9814,'pilot_cosigner','联合审批',74,'5','0');
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password)
SELECT r.role_id,@localDept,r.role_key,r.role_name,u.password FROM sys_role r CROSS JOIN sys_user u
WHERE r.role_id BETWEEN 9811 AND 9814 AND u.user_name='admin';
INSERT INTO sys_user_role VALUES (9811,9811),(9812,9812),(9813,9813),(9814,9814);
INSERT INTO sys_role_menu(role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m WHERE r.role_id BETWEEN 9811 AND 9814 AND (
  m.menu_id IN (1761400000000098300,1761400000000098700,1761400000000011618,1761400000000011619,1761400000000011632)
  OR (r.role_id=9811 AND m.perms='biz:apps:manage')
  OR (r.role_id=9812 AND m.perms='biz:apps:apply')
  OR (r.role_id IN (9813,9814) AND m.perms='biz:apps:review'));

-- Independent organization for hierarchical review, without changing the native workflow fixture.
INSERT INTO sys_dept(dept_id,parent_id,ancestors,dept_name,leader) VALUES
(9881,0,'0','审批演练事业部',9814),(9882,9881,'0,9881','审批演练小组',9813);
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password)
SELECT 9815,9882,'pilot_org','组织申请',password FROM sys_user WHERE user_name='admin';
INSERT INTO sys_user_role VALUES(9815,9812);
