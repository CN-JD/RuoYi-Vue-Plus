INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8311300,'managed_loan_3','设备借用审批 V3','1762300000000000100','3',1,'/erp/loan',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8311301,8311300,0,'start','开始',NULL,NULL,'/erp/loan','100,100'),
(8311302,8311300,1,'apply','申请人','${initiator}','0','/erp/loan','100,220'),
(8311303,8311300,1,'review','借用审批','${reviewers}','0','/erp/loan','100,340'),
(8311304,8311300,2,'end','结束',NULL,NULL,'/erp/loan','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8311305,8311300,'start',0,'apply',1,'PASS'),
(8311306,8311300,'apply',1,'review',1,'PASS'),
(8311307,8311300,'review',1,'end',2,'PASS'),
(8311308,8311300,'review',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8311400,'managed_loan_4','设备借用审批 V4','1762300000000000100','4',1,'/erp/loan',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8311401,8311400,0,'start','开始',NULL,NULL,'/erp/loan','100,100'),
(8311402,8311400,1,'apply','申请人','${initiator}','0','/erp/loan','100,220'),
(8311403,8311400,1,'departmentReview','借用审批','${reviewers}','0','/erp/loan','100,340'),
(8311404,8311400,2,'end','结束',NULL,NULL,'/erp/loan','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8311405,8311400,'start',0,'apply',1,'PASS'),
(8311406,8311400,'apply',1,'departmentReview',1,'PASS'),
(8311407,8311400,'departmentReview',1,'end',2,'PASS'),
(8311408,8311400,'departmentReview',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8311600,'managed_loan_6','设备借用审批 V6','1762300000000000100','6',1,'/erp/loan',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8311601,8311600,0,'start','开始',NULL,NULL,'/erp/loan','100,100'),
(8311602,8311600,1,'apply','申请人','${initiator}','0','/erp/loan','100,220'),
(8311603,8311600,1,'reviewWithReason','借用审批','${reviewers}','0','/erp/loan','100,340'),
(8311604,8311600,2,'end','结束',NULL,NULL,'/erp/loan','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8311605,8311600,'start',0,'apply',1,'PASS'),
(8311606,8311600,'apply',1,'reviewWithReason',1,'PASS'),
(8311607,8311600,'reviewWithReason',1,'end',2,'PASS'),
(8311608,8311600,'reviewWithReason',1,'apply',1,'REJECT');
UPDATE flow_node SET node_ratio='0' WHERE definition_id IN (8311300,8311400,8311600) AND node_type IN (0,2) AND node_ratio IS NULL;
