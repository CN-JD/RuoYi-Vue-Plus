INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8331100,'managed_stocktake_1','库存盘点审批 V1','1762300000000000100','1',1,'/erp/stocktake',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8331101,8331100,0,'start','开始',NULL,NULL,'/erp/stocktake','100,100'),
(8331102,8331100,1,'apply','申请人','${initiator}','0','/erp/stocktake','100,220'),
(8331103,8331100,1,'review','仓库复核员','${reviewers}','0','/erp/stocktake','100,340'),
(8331104,8331100,2,'end','结束',NULL,NULL,'/erp/stocktake','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8331105,8331100,'start',0,'apply',1,'PASS'),
(8331106,8331100,'apply',1,'review',1,'PASS'),
(8331107,8331100,'review',1,'end',2,'PASS'),
(8331108,8331100,'review',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8331200,'managed_stocktake_2','库存盘点审批 V2','1762300000000000100','2',1,'/erp/stocktake',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8331201,8331200,0,'start','开始',NULL,NULL,'/erp/stocktake','100,100'),
(8331202,8331200,1,'apply','申请人','${initiator}','0','/erp/stocktake','100,220'),
(8331203,8331200,1,'officeReview','仓库复核员','${reviewers}','0','/erp/stocktake','100,340'),
(8331204,8331200,2,'end','结束',NULL,NULL,'/erp/stocktake','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8331205,8331200,'start',0,'apply',1,'PASS'),
(8331206,8331200,'apply',1,'officeReview',1,'PASS'),
(8331207,8331200,'officeReview',1,'end',2,'PASS'),
(8331208,8331200,'officeReview',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8331400,'managed_stocktake_4','库存盘点审批 V4','1762300000000000100','4',1,'/erp/stocktake',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8331401,8331400,0,'start','开始',NULL,NULL,'/erp/stocktake','100,100'),
(8331402,8331400,1,'apply','申请人','${initiator}','0','/erp/stocktake','100,220'),
(8331403,8331400,1,'reviewWithReason','仓库复核员','${reviewers}','0','/erp/stocktake','100,340'),
(8331404,8331400,2,'end','结束',NULL,NULL,'/erp/stocktake','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8331405,8331400,'start',0,'apply',1,'PASS'),
(8331406,8331400,'apply',1,'reviewWithReason',1,'PASS'),
(8331407,8331400,'reviewWithReason',1,'end',2,'PASS'),
(8331408,8331400,'reviewWithReason',1,'apply',1,'REJECT');
UPDATE flow_node SET node_ratio='0' WHERE definition_id IN (8331100,8331200,8331400) AND node_type IN (0,2) AND node_ratio IS NULL;
