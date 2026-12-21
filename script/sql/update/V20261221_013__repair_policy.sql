-- Existing applications and in-flight requests retain the original policy.
ALTER TABLE erp_repair_binding ADD COLUMN policy_version TINYINT NOT NULL DEFAULT 1;
ALTER TABLE erp_repair_binding ADD CONSTRAINT ck_repair_binding_policy CHECK (policy_version IN (1,2));
ALTER TABLE erp_repair_release ADD COLUMN policy_version TINYINT NOT NULL DEFAULT 1;
ALTER TABLE erp_repair_release ADD CONSTRAINT ck_repair_release_policy CHECK (policy_version IN (1,2));

-- Deployment may grant this separately. Never grant it automatically to applicants.
INSERT INTO sys_menu(menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098705,'维修验收',1761400000000098700,5,'#','','F','biz:apps:accept','#',CURRENT_TIMESTAMP);
