-- MySQL 8. Single organization, department-scoped review. No inventory posting.
CREATE TABLE erp_requisition (
    id BIGINT PRIMARY KEY,
    document_no VARCHAR(64) NOT NULL UNIQUE,
    applicant_id BIGINT NOT NULL,
    applicant_name VARCHAR(64) NOT NULL,
    dept_id BIGINT NOT NULL,
    apply_date DATE NOT NULL,
    reason VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL,
    version INT NOT NULL,
    submit_time DATETIME,
    approve_by BIGINT,
    approve_time DATETIME,
    create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status IN ('DRAFT','PENDING','REJECTED','APPROVED','VOIDED'))
) ENGINE=InnoDB;
CREATE INDEX idx_req_owner ON erp_requisition(applicant_id, id);
CREATE INDEX idx_req_dept ON erp_requisition(dept_id, status, id);

CREATE TABLE erp_requisition_item (
    id BIGINT PRIMARY KEY,
    requisition_id BIGINT NOT NULL,
    line_no INT NOT NULL,
    category_code VARCHAR(48) NOT NULL,
    item_code VARCHAR(48) NOT NULL,
    item_name VARCHAR(64) NOT NULL,
    specification VARCHAR(64) NOT NULL,
    unit VARCHAR(16) NOT NULL,
    quantity INT NOT NULL,
    UNIQUE (requisition_id,line_no),
    FOREIGN KEY (requisition_id) REFERENCES erp_requisition(id),
    CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE erp_document_history (
    id BIGINT PRIMARY KEY,
    document_type VARCHAR(48) NOT NULL,
    document_id BIGINT NOT NULL,
    version INT NOT NULL,
    action_code VARCHAR(32) NOT NULL,
    from_status VARCHAR(16),
    to_status VARCHAR(16) NOT NULL,
    operator_id BIGINT NOT NULL,
    operator_name VARCHAR(64) NOT NULL,
    opinion VARCHAR(200),
    create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (document_type,document_id,version)
) ENGINE=InnoDB;

CREATE TABLE erp_idempotency (
    operator_id BIGINT NOT NULL,
    operation_code VARCHAR(64) NOT NULL,
    request_id VARCHAR(64) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    document_id BIGINT,
    document_no VARCHAR(64),
    result_version INT,
    result_status VARCHAR(16),
    create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (operator_id,operation_code,request_id)
) ENGINE=InnoDB;

INSERT INTO sys_serial_rule (code,name,prefix,cycle,width,initial_value,increment_by,enabled)
VALUES ('ERP_LY','物品领用申请','LY','NONE',7,1,1,TRUE);
INSERT INTO sys_category (code,name,kind,sort_num) VALUES ('OFFICE','办公用品','ERP_SUPPLY',1);
INSERT INTO sys_user_group (code,name,enabled) VALUES ('ERP_APPROVER','领用审批人员',TRUE);

INSERT INTO sys_menu (menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098300,'ERP 管理',0,6,'erp','','M','','shopping',CURRENT_TIMESTAMP),
(1761400000000098301,'物品领用申请',1761400000000098300,1,'requisition','erp/requisition/index','C','erp:requisition:list','form',CURRENT_TIMESTAMP),
(1761400000000098302,'查看',1761400000000098301,1,'#','','F','erp:requisition:query','#',CURRENT_TIMESTAMP),
(1761400000000098303,'新增',1761400000000098301,2,'#','','F','erp:requisition:add','#',CURRENT_TIMESTAMP),
(1761400000000098304,'编辑',1761400000000098301,3,'#','','F','erp:requisition:edit','#',CURRENT_TIMESTAMP),
(1761400000000098305,'提交',1761400000000098301,4,'#','','F','erp:requisition:submit','#',CURRENT_TIMESTAMP),
(1761400000000098306,'撤回',1761400000000098301,5,'#','','F','erp:requisition:withdraw','#',CURRENT_TIMESTAMP),
(1761400000000098307,'批准',1761400000000098301,6,'#','','F','erp:requisition:approve','#',CURRENT_TIMESTAMP),
(1761400000000098308,'驳回',1761400000000098301,7,'#','','F','erp:requisition:reject','#',CURRENT_TIMESTAMP),
(1761400000000098309,'作废',1761400000000098301,8,'#','','F','erp:requisition:void','#',CURRENT_TIMESTAMP),
(1761400000000098310,'历史',1761400000000098301,9,'#','','F','erp:requisition:history','#',CURRENT_TIMESTAMP),
(1761400000000098311,'全域审计查看',1761400000000098301,10,'#','','F','erp:requisition:audit','#',CURRENT_TIMESTAMP);
