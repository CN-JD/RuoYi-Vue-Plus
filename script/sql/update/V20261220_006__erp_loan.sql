CREATE TABLE erp_loan (
    id BIGINT PRIMARY KEY,
    borrower_id BIGINT NOT NULL,
    purpose VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL,
    version INT NOT NULL,
    definition_version INT NOT NULL,
    INDEX idx_loan_owner (borrower_id,id),
    CHECK (status IN ('DRAFT','PENDING','APPROVED','ISSUED','PARTIAL','CLOSED')),
    CHECK (version>0 AND definition_version>0)
) ENGINE=InnoDB;

CREATE TABLE erp_loan_line (
    id BIGINT PRIMARY KEY,
    loan_id BIGINT NOT NULL,
    device_code VARCHAR(48) NOT NULL,
    qty INT NOT NULL,
    UNIQUE (loan_id,device_code),
    UNIQUE (loan_id,id),
    FOREIGN KEY (loan_id) REFERENCES erp_loan(id),
    CHECK (qty BETWEEN 1 AND 1000)
) ENGINE=InnoDB;

CREATE TABLE erp_loan_movement (
    loan_id BIGINT NOT NULL,
    line_id BIGINT NOT NULL,
    version INT NOT NULL,
    delta INT NOT NULL,
    PRIMARY KEY (loan_id,version,line_id),
    FOREIGN KEY (loan_id,line_id) REFERENCES erp_loan_line(loan_id,id),
    CHECK (delta<>0 AND delta BETWEEN -1000 AND 1000)
) ENGINE=InnoDB;

INSERT INTO erp_document_release VALUES ('loan',1,1);
INSERT INTO sys_user_group (code,name,enabled) VALUES ('LOAN_REVIEWER','设备审批',TRUE),('LOAN_CUSTODIAN','设备保管',TRUE);

INSERT INTO sys_menu (menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098401,'办公设备借还',1761400000000098300,2,'loan','erp/loan/index','C','erp:loan:list','form',CURRENT_TIMESTAMP),
(1761400000000098402,'查看',1761400000000098401,1,'#','','F','erp:loan:query','#',CURRENT_TIMESTAMP),
(1761400000000098403,'申请',1761400000000098401,2,'#','','F','erp:loan:add','#',CURRENT_TIMESTAMP),
(1761400000000098404,'编辑',1761400000000098401,3,'#','','F','erp:loan:edit','#',CURRENT_TIMESTAMP),
(1761400000000098405,'提交',1761400000000098401,4,'#','','F','erp:loan:submit','#',CURRENT_TIMESTAMP),
(1761400000000098406,'批准',1761400000000098401,5,'#','','F','erp:loan:approve','#',CURRENT_TIMESTAMP),
(1761400000000098407,'退回草稿',1761400000000098401,6,'#','','F','erp:loan:reject','#',CURRENT_TIMESTAMP),
(1761400000000098408,'整单借出',1761400000000098401,7,'#','','F','erp:loan:issue','#',CURRENT_TIMESTAMP),
(1761400000000098409,'登记归还',1761400000000098401,8,'#','','F','erp:loan:receive','#',CURRENT_TIMESTAMP),
(1761400000000098410,'历史',1761400000000098401,9,'#','','F','erp:loan:history','#',CURRENT_TIMESTAMP),
(1761400000000098411,'全域审计查看',1761400000000098401,10,'#','','F','erp:loan:audit','#',CURRENT_TIMESTAMP);
