-- Local ry-vue only. Supply three fresh BCrypt hashes as session variables.
START TRANSACTION;
SET @dept=(SELECT dept_id FROM sys_user WHERE user_name='admin' AND del_flag='0');
INSERT INTO sys_role(role_id,role_key,role_name,role_sort,data_scope,status) VALUES
(98001,'erp_demo_request','申请体验',61,'5','0'),
(98002,'erp_demo_review','审批体验',62,'3','0'),
(98003,'erp_demo_keep','设备交接体验',63,'3','0');
INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password) VALUES
(98001,@dept,'erp_apply','申请员',@applicant),
(98002,@dept,'erp_review','审批员',@reviewer),
(98003,@dept,'erp_store','设备保管员',@keeper);
INSERT INTO sys_user_role VALUES (98001,98001),(98002,98002),(98003,98003);
INSERT INTO sys_role_menu(role_id,menu_id)
SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
WHERE r.role_id IN (98001,98002,98003) AND (
 m.menu_id=1761400000000098300
 OR (r.role_id<>98003 AND m.menu_id IN (1761400000000011618,1761400000000011619,1761400000000011632))
 OR (r.role_id=98002 AND (m.menu_id=1761400000000011616 OR m.perms IN ('workflow:definition:list','workflow:definition:query')))
 OR (m.perms REGEXP '^erp:(requisition|booking|loan|stocktake):' AND (
   (r.role_id<>98003 AND SUBSTRING_INDEX(m.perms,':',-1) IN ('list','query','history'))
   OR (r.role_id=98001 AND SUBSTRING_INDEX(m.perms,':',-1) IN ('add','edit','submit','withdraw','cancel','void'))
   OR (r.role_id=98002 AND SUBSTRING_INDEX(m.perms,':',-1) IN ('approve','reject'))
   OR (r.role_id=98003 AND m.perms IN ('erp:loan:list','erp:loan:history','erp:loan:query','erp:loan:issue','erp:loan:receive'))
 )));
INSERT INTO sys_user_group_member VALUES ('ERP_APPROVER',98002),('LOAN_REVIEWER',98002),
 ('BOOKING_REVIEWER',98002),('STOCKTAKE_REVIEWER',98002),('LOAN_CUSTODIAN',98003);
INSERT INTO erp_room(room_code,room_name) VALUES ('A','小会议室'),('B','大会议室'),('C','培训室');
INSERT INTO erp_stock(sku_code,sku_name,quantity) VALUES ('A','打印纸',20),('B','墨盒',10);
UPDATE erp_document_release SET active_version=CASE WHEN document_type IN ('requisition','loan') THEN 6 ELSE 4 END,
 revision=revision+1 WHERE document_type IN ('requisition','loan','booking','stocktake') AND active_version=1 AND revision=1;
COMMIT;
