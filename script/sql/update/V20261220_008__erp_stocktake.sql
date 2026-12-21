CREATE TABLE erp_stock (
    sku_code VARCHAR(32) PRIMARY KEY,
    sku_name VARCHAR(100) NOT NULL,
    quantity INT NOT NULL CHECK (quantity >= 0),
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    enabled BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE erp_stocktake (
    id BIGINT PRIMARY KEY,
    applicant_id BIGINT NOT NULL,
    purpose VARCHAR(200) NOT NULL,
    count_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL,
    version INT NOT NULL,
    definition_version INT NOT NULL,
    INDEX idx_stocktake_owner (applicant_id,id),
    CHECK (status IN ('DRAFT','PENDING','POSTED')),
    CHECK (version>0 AND definition_version>0)
) ENGINE=InnoDB;

CREATE TABLE erp_stocktake_line (
    id BIGINT PRIMARY KEY,
    stocktake_id BIGINT NOT NULL,
    sku_code VARCHAR(32) NOT NULL,
    sku_name VARCHAR(100) NOT NULL,
    counted INT NOT NULL CHECK (counted BETWEEN 0 AND 999999),
    book_qty INT NOT NULL,
    stock_version BIGINT NOT NULL,
    UNIQUE (stocktake_id,sku_code),
    FOREIGN KEY (stocktake_id) REFERENCES erp_stocktake(id),
    FOREIGN KEY (sku_code) REFERENCES erp_stock(sku_code)
) ENGINE=InnoDB;

INSERT INTO erp_document_release VALUES ('stocktake',1,1);
INSERT INTO sys_user_group (code,name,enabled) VALUES ('STOCKTAKE_REVIEWER','仓库复核',TRUE);

INSERT INTO sys_menu (menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098601,'库存盘点',1761400000000098300,4,'stocktake','erp/stocktake/index','C','erp:stocktake:list','form',CURRENT_TIMESTAMP),
(1761400000000098602,'查看',1761400000000098601,1,'#','','F','erp:stocktake:query','#',CURRENT_TIMESTAMP),
(1761400000000098603,'申请',1761400000000098601,2,'#','','F','erp:stocktake:add','#',CURRENT_TIMESTAMP),
(1761400000000098604,'编辑',1761400000000098601,3,'#','','F','erp:stocktake:edit','#',CURRENT_TIMESTAMP),
(1761400000000098605,'提交',1761400000000098601,4,'#','','F','erp:stocktake:submit','#',CURRENT_TIMESTAMP),
(1761400000000098606,'批准',1761400000000098601,5,'#','','F','erp:stocktake:approve','#',CURRENT_TIMESTAMP),
(1761400000000098607,'退回草稿',1761400000000098601,6,'#','','F','erp:stocktake:reject','#',CURRENT_TIMESTAMP),
(1761400000000098610,'历史',1761400000000098601,9,'#','','F','erp:stocktake:history','#',CURRENT_TIMESTAMP),
(1761400000000098611,'全域审计查看',1761400000000098601,10,'#','','F','erp:stocktake:audit','#',CURRENT_TIMESTAMP);
