-- Install once after ry_workflow.sql. Activation is a separate release CAS.
CREATE TABLE erp_approval_instance (
    document_type VARCHAR(32) NOT NULL,
    document_id BIGINT NOT NULL,
    release_id INT NOT NULL,
    instance_id BIGINT NOT NULL UNIQUE,
    definition_id BIGINT NOT NULL,
    PRIMARY KEY(document_type,document_id)
) ENGINE=InnoDB;
