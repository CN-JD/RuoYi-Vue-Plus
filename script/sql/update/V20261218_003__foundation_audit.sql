-- Append nullable audit fields. Existing business keys, counters and history stay intact.
ALTER TABLE sys_serial_rule ADD COLUMN create_dept BIGINT NULL;
ALTER TABLE sys_serial_rule ADD COLUMN create_by BIGINT NULL;
ALTER TABLE sys_serial_rule ADD COLUMN create_time DATETIME NULL;
ALTER TABLE sys_serial_rule ADD COLUMN update_by BIGINT NULL;
ALTER TABLE sys_serial_rule ADD COLUMN update_time DATETIME NULL;

ALTER TABLE sys_user_group ADD COLUMN create_dept BIGINT NULL;
ALTER TABLE sys_user_group ADD COLUMN create_by BIGINT NULL;
ALTER TABLE sys_user_group ADD COLUMN create_time DATETIME NULL;
ALTER TABLE sys_user_group ADD COLUMN update_by BIGINT NULL;
ALTER TABLE sys_user_group ADD COLUMN update_time DATETIME NULL;

ALTER TABLE sys_category ADD COLUMN create_dept BIGINT NULL;
ALTER TABLE sys_category ADD COLUMN create_by BIGINT NULL;
ALTER TABLE sys_category ADD COLUMN create_time DATETIME NULL;
ALTER TABLE sys_category ADD COLUMN update_by BIGINT NULL;
ALTER TABLE sys_category ADD COLUMN update_time DATETIME NULL;

ALTER TABLE sys_data_change ADD COLUMN create_dept BIGINT NULL;
ALTER TABLE sys_data_change ADD COLUMN create_by BIGINT NULL;
ALTER TABLE sys_data_change ADD COLUMN create_time DATETIME NULL;
ALTER TABLE sys_data_change ADD COLUMN update_by BIGINT NULL;
ALTER TABLE sys_data_change ADD COLUMN update_time DATETIME NULL;
