INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8321100,'managed_booking_1','会议室预约审批 V1','1762300000000000100','1',1,'/erp/booking',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8321101,8321100,0,'start','开始',NULL,NULL,'/erp/booking','100,100'),
(8321102,8321100,1,'apply','申请人','${initiator}','0','/erp/booking','100,220'),
(8321103,8321100,1,'review','会议室管理员','${reviewers}','0','/erp/booking','100,340'),
(8321104,8321100,2,'end','结束',NULL,NULL,'/erp/booking','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8321105,8321100,'start',0,'apply',1,'PASS'),
(8321106,8321100,'apply',1,'review',1,'PASS'),
(8321107,8321100,'review',1,'end',2,'PASS'),
(8321108,8321100,'review',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8321200,'managed_booking_2','会议室预约审批 V2','1762300000000000100','2',1,'/erp/booking',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8321201,8321200,0,'start','开始',NULL,NULL,'/erp/booking','100,100'),
(8321202,8321200,1,'apply','申请人','${initiator}','0','/erp/booking','100,220'),
(8321203,8321200,1,'officeReview','会议室管理员','${reviewers}','0','/erp/booking','100,340'),
(8321204,8321200,2,'end','结束',NULL,NULL,'/erp/booking','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8321205,8321200,'start',0,'apply',1,'PASS'),
(8321206,8321200,'apply',1,'officeReview',1,'PASS'),
(8321207,8321200,'officeReview',1,'end',2,'PASS'),
(8321208,8321200,'officeReview',1,'apply',1,'REJECT');

INSERT INTO flow_definition (id,flow_code,flow_name,category,version,is_publish,form_path,create_time)
VALUES (8321400,'managed_booking_4','会议室预约审批 V4','1762300000000000100','4',1,'/erp/booking',NOW());
INSERT INTO flow_node (id,definition_id,node_type,node_code,node_name,permission_flag,node_ratio,form_path,coordinate) VALUES
(8321401,8321400,0,'start','开始',NULL,NULL,'/erp/booking','100,100'),
(8321402,8321400,1,'apply','申请人','${initiator}','0','/erp/booking','100,220'),
(8321403,8321400,1,'reviewWithReason','会议室管理员','${reviewers}','0','/erp/booking','100,340'),
(8321404,8321400,2,'end','结束',NULL,NULL,'/erp/booking','100,460');
INSERT INTO flow_skip (id,definition_id,now_node_code,now_node_type,next_node_code,next_node_type,skip_type) VALUES
(8321405,8321400,'start',0,'apply',1,'PASS'),
(8321406,8321400,'apply',1,'reviewWithReason',1,'PASS'),
(8321407,8321400,'reviewWithReason',1,'end',2,'PASS'),
(8321408,8321400,'reviewWithReason',1,'apply',1,'REJECT');
UPDATE flow_node SET node_ratio='0' WHERE definition_id IN (8321100,8321200,8321400) AND node_type IN (0,2) AND node_ratio IS NULL;
