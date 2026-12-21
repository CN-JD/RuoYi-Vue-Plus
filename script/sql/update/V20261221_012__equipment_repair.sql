-- Deployment owns the binding and equipment directory. No default grants.
CREATE TABLE erp_repair_binding (
    code VARCHAR(32) PRIMARY KEY,
    device_field VARCHAR(40) NOT NULL,
    fault_field VARCHAR(40) NOT NULL,
    CHECK (device_field <> fault_field),
    FOREIGN KEY (code) REFERENCES biz_application(code)
) ENGINE=InnoDB;

CREATE TABLE erp_repair_release (
    code VARCHAR(32) NOT NULL,
    version INT NOT NULL,
    device_field VARCHAR(40) NOT NULL,
    fault_field VARCHAR(40) NOT NULL,
    PRIMARY KEY(code,version),
    FOREIGN KEY (code,version) REFERENCES biz_release(code,version)
) ENGINE=InnoDB;

CREATE TABLE erp_repair_device (
    device VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    technician BIGINT NOT NULL,
    active_request BIGINT UNIQUE,
    FOREIGN KEY (active_request) REFERENCES biz_request(id)
) ENGINE=InnoDB;

CREATE TABLE erp_repair_job (
    request_id BIGINT PRIMARY KEY,
    device VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    fault VARCHAR(500) NOT NULL,
    technician BIGINT NOT NULL,
    state VARCHAR(16) NOT NULL,
    revision INT NOT NULL,
    CHECK (state IN ('OPEN','WORKING','VERIFY','CLOSED')),
    FOREIGN KEY (device) REFERENCES erp_repair_device(device),
    FOREIGN KEY (request_id) REFERENCES biz_request(id),
    INDEX (technician,state)
) ENGINE=InnoDB;

CREATE TABLE erp_repair_event (
    request_id BIGINT NOT NULL,
    revision INT NOT NULL,
    action_code VARCHAR(16) NOT NULL,
    actor_id BIGINT NOT NULL,
    note VARCHAR(500) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY(request_id,revision),
    FOREIGN KEY(request_id) REFERENCES erp_repair_job(request_id)
) ENGINE=InnoDB;

INSERT INTO sys_menu(menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098704,'维修履约',1761400000000098700,4,'#','','F','biz:apps:repair','#',CURRENT_TIMESTAMP);
