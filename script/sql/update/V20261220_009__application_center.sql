-- Definitions never contain executable code, SQL or client-provided form paths.
CREATE TABLE biz_application (
    code VARCHAR(32) PRIMARY KEY,
    revision INT NOT NULL DEFAULT 0,
    active_version INT NOT NULL DEFAULT 0,
    draft MEDIUMTEXT,
    updated_by VARCHAR(64),
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE biz_release (
    code VARCHAR(32) NOT NULL,
    version INT NOT NULL,
    definition MEDIUMTEXT NOT NULL,
    graph_id BIGINT,
    published_by VARCHAR(64) NOT NULL,
    published_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (code,version)
);
CREATE TABLE biz_release_log (
    code VARCHAR(32) NOT NULL,
    revision INT NOT NULL,
    previous_version INT NOT NULL,
    version INT NOT NULL,
    operator_name VARCHAR(64) NOT NULL,
    changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (code,revision)
);
CREATE TABLE biz_document_binding (
    code VARCHAR(32) NOT NULL,
    document_id BIGINT NOT NULL,
    version INT NOT NULL,
    PRIMARY KEY (code,document_id),
    FOREIGN KEY(code,version) REFERENCES biz_release(code,version)
);
CREATE TABLE biz_request (
    id BIGINT PRIMARY KEY,
    code VARCHAR(32) NOT NULL,
    release_version INT NOT NULL,
    applicant_id BIGINT NOT NULL,
    applicant_name VARCHAR(64) NOT NULL,
    form_data MEDIUMTEXT NOT NULL,
    state VARCHAR(16) NOT NULL,
    revision INT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    KEY (applicant_id,created_at),
    FOREIGN KEY(code,release_version) REFERENCES biz_release(code,version)
);
CREATE TABLE biz_request_event (
    request_id BIGINT NOT NULL,
    revision INT NOT NULL,
    actor_id BIGINT NOT NULL,
    actor_name VARCHAR(64) NOT NULL,
    action_code VARCHAR(16) NOT NULL,
    opinion VARCHAR(200),
    form_data MEDIUMTEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(request_id,revision),
    FOREIGN KEY(request_id) REFERENCES biz_request(id)
);
INSERT INTO sys_menu(menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098700,'业务应用中心',1761400000000098300,0,'apps','erp/apps/index','C','biz:apps:list','component',CURRENT_TIMESTAMP),
(1761400000000098701,'设计与发布',1761400000000098700,1,'#','','F','biz:apps:manage','#',CURRENT_TIMESTAMP),
(1761400000000098702,'提交申请',1761400000000098700,2,'#','','F','biz:apps:apply','#',CURRENT_TIMESTAMP),
(1761400000000098703,'办理审批',1761400000000098700,3,'#','','F','biz:apps:review','#',CURRENT_TIMESTAMP);
