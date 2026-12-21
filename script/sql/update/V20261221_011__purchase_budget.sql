-- Provision one isolated account for an application before its first publication.
-- No accounts, grants or opening balances are seeded by this migration.
CREATE TABLE erp_purchase_budget (
    code VARCHAR(32) PRIMARY KEY,
    amount_field VARCHAR(40) NOT NULL,
    opening_cents BIGINT NOT NULL,
    available_cents BIGINT NOT NULL,
    UNIQUE KEY uk_purchase_amount (code,amount_field),
    CONSTRAINT ck_purchase_balance CHECK (opening_cents > 0 AND available_cents BETWEEN 0 AND opening_cents),
    FOREIGN KEY (code) REFERENCES biz_application(code)
) ENGINE=InnoDB;

CREATE TABLE erp_purchase_release (
    code VARCHAR(32) NOT NULL,
    version INT NOT NULL,
    amount_field VARCHAR(40) NOT NULL,
    PRIMARY KEY (code,version),
    FOREIGN KEY (code,version) REFERENCES biz_release(code,version),
    FOREIGN KEY (code,amount_field) REFERENCES erp_purchase_budget(code,amount_field)
) ENGINE=InnoDB;

CREATE TABLE erp_purchase_hold (
    request_id BIGINT PRIMARY KEY,
    code VARCHAR(32) NOT NULL,
    release_version INT NOT NULL,
    revision INT NOT NULL,
    amount_cents BIGINT NOT NULL,
    remaining_cents BIGINT NOT NULL,
    actor_id BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT ck_purchase_hold CHECK (amount_cents > 0 AND remaining_cents >= 0),
    FOREIGN KEY (request_id) REFERENCES biz_request(id),
    FOREIGN KEY (code,release_version) REFERENCES erp_purchase_release(code,version)
) ENGINE=InnoDB;
