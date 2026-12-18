-- MySQL 8 / InnoDB. Apply once after ry_vue.sql.
CREATE TABLE sys_serial_rule (
    code VARCHAR(48) NOT NULL PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    prefix VARCHAR(24) NOT NULL,
    cycle VARCHAR(8) NOT NULL,
    width INT NOT NULL,
    initial_value BIGINT NOT NULL,
    increment_by BIGINT NOT NULL,
    enabled BOOLEAN NOT NULL,
    last_period VARCHAR(8),
    issued_value BIGINT,
    CHECK (cycle IN ('NONE', 'YEAR', 'MONTH', 'DAY')),
    CHECK (width BETWEEN 1 AND 15 AND initial_value > 0 AND increment_by > 0)
) ENGINE=InnoDB;

INSERT INTO sys_menu (menu_id, menu_name, parent_id, order_num, path, component, menu_type, perms, icon, create_time)
VALUES
(1761400000000098100, '流水号管理', 1761400000000000001, 18, 'serial', 'system/serial/index', 'C', 'system:serial:list', 'edit', CURRENT_TIMESTAMP),
(1761400000000098101, '新增规则', 1761400000000098100, 1, '#', '', 'F', 'system:serial:add', '#', CURRENT_TIMESTAMP),
(1761400000000098102, '修改规则', 1761400000000098100, 2, '#', '', 'F', 'system:serial:edit', '#', CURRENT_TIMESTAMP);
