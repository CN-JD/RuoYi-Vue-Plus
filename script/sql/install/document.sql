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

CREATE TABLE erp_document_release (
    document_type VARCHAR(64) PRIMARY KEY,
    active_version INT NOT NULL,
    revision INT NOT NULL,
    CHECK (active_version > 0 AND revision > 0)
);

INSERT INTO sys_menu (menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098300,'ERP 管理',0,6,'erp','','M','','shopping',CURRENT_TIMESTAMP);
