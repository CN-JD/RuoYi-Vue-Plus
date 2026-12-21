INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8301300,'managed_req_3','物品领用审批 V3','1762300000000000100','3',1,'/erp/requisition',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8301301,8301300,0,'start','开始',NULL,NULL,'/erp/requisition','100,100'),
(8301302,8301300,1,'apply','申请人','${initiator}','0','/erp/requisition','100,220'),
(8301303,8301300,1,'review','部门审批','${reviewers}','0','/erp/requisition','100,340'),
(8301304,8301300,2,'end','结束',NULL,NULL,'/erp/requisition','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8301305,8301300,'start',0,'apply',1,'PASS'),
(8301306,8301300,'apply',1,'review',1,'PASS'),
(8301307,8301300,'review',1,'end',2,'PASS'),
(8301308,8301300,'review',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8301400,'managed_req_4','物品领用审批 V4','1762300000000000100','4',1,'/erp/requisition',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8301401,8301400,0,'start','开始',NULL,NULL,'/erp/requisition','100,100'),
(8301402,8301400,1,'apply','申请人','${initiator}','0','/erp/requisition','100,220'),
(8301403,8301400,1,'departmentReview','部门审批','${reviewers}','0','/erp/requisition','100,340'),
(8301404,8301400,2,'end','结束',NULL,NULL,'/erp/requisition','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8301405,8301400,'start',0,'apply',1,'PASS'),
(8301406,8301400,'apply',1,'departmentReview',1,'PASS'),
(8301407,8301400,'departmentReview',1,'end',2,'PASS'),
(8301408,8301400,'departmentReview',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8301600,'managed_req_6','物品领用审批 V6','1762300000000000100','6',1,'/erp/requisition',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8301601,8301600,0,'start','开始',NULL,NULL,'/erp/requisition','100,100'),
(8301602,8301600,1,'apply','申请人','${initiator}','0','/erp/requisition','100,220'),
(8301603,8301600,1,'reviewWithReason','部门审批','${reviewers}','0','/erp/requisition','100,340'),
(8301604,8301600,2,'end','结束',NULL,NULL,'/erp/requisition','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8301605,8301600,'start',0,'apply',1,'PASS'),
(8301606,8301600,'apply',1,'reviewWithReason',1,'PASS'),
(8301607,8301600,'reviewWithReason',1,'end',2,'PASS'),
(8301608,8301600,'reviewWithReason',1,'apply',1,'REJECT');
UPDATE flow_node SET node_ratio='0' WHERE definition_id IN (8301300,8301400,8301600) AND node_type IN (0,2) AND node_ratio IS NULL;
