-- MySQL 8 / InnoDB
CREATE TABLE sys_user_group (
    code VARCHAR(48) PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    enabled BOOLEAN NOT NULL
) ENGINE=InnoDB;

CREATE TABLE sys_user_group_member (
    group_code VARCHAR(48) NOT NULL,
    user_id BIGINT NOT NULL,
    PRIMARY KEY (group_code, user_id),
    FOREIGN KEY (group_code) REFERENCES sys_user_group(code) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE sys_category (
    code VARCHAR(48) PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    kind VARCHAR(48) NOT NULL,
    parent_code VARCHAR(48),
    sort_num INT NOT NULL,
    FOREIGN KEY (parent_code) REFERENCES sys_category(code)
) ENGINE=InnoDB;

CREATE TABLE sys_data_change (
    change_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    module_key VARCHAR(48) NOT NULL,
    biz_key VARCHAR(64) NOT NULL,
    operation VARCHAR(12) NOT NULL,
    field_name VARCHAR(64) NOT NULL,
    old_value VARCHAR(256),
    new_value VARCHAR(256),
    actor VARCHAR(64) NOT NULL,
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
    INDEX idx_change_business (module_key, biz_key, change_id)
) ENGINE=InnoDB;

INSERT INTO sys_menu (menu_id, menu_name, parent_id, order_num, path, component, menu_type, perms, icon, create_time)
VALUES
(1761400000000098200, '用户组', 1761400000000000001, 200, 'userGroup', 'system/userGroup/index', 'C', 'system:userGroup:list', 'edit', CURRENT_TIMESTAMP),
(1761400000000098201, '新增用户组', 1761400000000098200, 1, '#', '', 'F', 'system:userGroup:add', '#', CURRENT_TIMESTAMP),
(1761400000000098202, '修改用户组', 1761400000000098200, 2, '#', '', 'F', 'system:userGroup:edit', '#', CURRENT_TIMESTAMP),
(1761400000000098203, '删除用户组', 1761400000000098200, 3, '#', '', 'F', 'system:userGroup:remove', '#', CURRENT_TIMESTAMP),
(1761400000000098204, '统一分类', 1761400000000000001, 204, 'category', 'system/category/index', 'C', 'system:category:list', 'edit', CURRENT_TIMESTAMP),
(1761400000000098205, '新增统一分类', 1761400000000098204, 1, '#', '', 'F', 'system:category:add', '#', CURRENT_TIMESTAMP),
(1761400000000098206, '修改统一分类', 1761400000000098204, 2, '#', '', 'F', 'system:category:edit', '#', CURRENT_TIMESTAMP),
(1761400000000098207, '删除统一分类', 1761400000000098204, 3, '#', '', 'F', 'system:category:remove', '#', CURRENT_TIMESTAMP),
(1761400000000098208, '数据变更日志', 1761400000000000108, 208, 'dataChange', 'system/dataChange/index', 'C', 'system:dataChange:list', 'edit', CURRENT_TIMESTAMP);
