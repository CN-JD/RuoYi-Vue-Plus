-- Null denotes the original single-review execution contract.
ALTER TABLE biz_request ADD COLUMN route_data MEDIUMTEXT NULL;
ALTER TABLE biz_request_event ADD COLUMN stage_name VARCHAR(32) NULL;
