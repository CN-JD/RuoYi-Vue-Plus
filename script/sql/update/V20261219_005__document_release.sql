ALTER TABLE erp_requisition ADD COLUMN definition_version INT NOT NULL DEFAULT 1;
CREATE TABLE erp_document_release (
    document_type VARCHAR(64) PRIMARY KEY,
    active_version INT NOT NULL,
    revision INT NOT NULL,
    CHECK (active_version > 0 AND revision > 0)
);
INSERT INTO erp_document_release(document_type,active_version,revision) VALUES ('requisition',1,1);
