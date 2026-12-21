CREATE TABLE erp_room (
    room_code VARCHAR(32) PRIMARY KEY,
    room_name VARCHAR(80) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE erp_booking (
    id BIGINT PRIMARY KEY,
    applicant_id BIGINT NOT NULL,
    purpose VARCHAR(200) NOT NULL,
    meeting_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL,
    version INT NOT NULL,
    definition_version INT NOT NULL,
    INDEX idx_booking_owner (applicant_id,id),
    CHECK (status IN ('DRAFT','PENDING','RESERVED','CANCELLED')),
    CHECK (version>0 AND definition_version>0)
) ENGINE=InnoDB;

CREATE TABLE erp_booking_line (
    id BIGINT PRIMARY KEY,
    booking_id BIGINT NOT NULL,
    room_code VARCHAR(32) NOT NULL,
    room_name VARCHAR(80) NOT NULL,
    start_hour INT NOT NULL,
    end_hour INT NOT NULL,
    UNIQUE (booking_id,room_code),
    FOREIGN KEY (booking_id) REFERENCES erp_booking(id),
    FOREIGN KEY (room_code) REFERENCES erp_room(room_code),
    CHECK (start_hour>=8 AND start_hour<end_hour AND end_hour<=20)
) ENGINE=InnoDB;

CREATE TABLE erp_room_slot (
    room_code VARCHAR(32) NOT NULL,
    meeting_date DATE NOT NULL,
    slot_hour INT NOT NULL,
    booking_id BIGINT NOT NULL,
    PRIMARY KEY (room_code,meeting_date,slot_hour),
    FOREIGN KEY (booking_id,room_code) REFERENCES erp_booking_line(booking_id,room_code),
    CHECK (slot_hour BETWEEN 8 AND 19)
) ENGINE=InnoDB;

INSERT INTO erp_document_release VALUES ('booking',1,1);
INSERT INTO sys_user_group (code,name,enabled) VALUES ('BOOKING_REVIEWER','会议室审批',TRUE);

INSERT INTO sys_menu (menu_id,menu_name,parent_id,order_num,path,component,menu_type,perms,icon,create_time) VALUES
(1761400000000098501,'会议室预约',1761400000000098300,3,'booking','erp/booking/index','C','erp:booking:list','form',CURRENT_TIMESTAMP),
(1761400000000098502,'查看',1761400000000098501,1,'#','','F','erp:booking:query','#',CURRENT_TIMESTAMP),
(1761400000000098503,'申请',1761400000000098501,2,'#','','F','erp:booking:add','#',CURRENT_TIMESTAMP),
(1761400000000098504,'编辑',1761400000000098501,3,'#','','F','erp:booking:edit','#',CURRENT_TIMESTAMP),
(1761400000000098505,'提交',1761400000000098501,4,'#','','F','erp:booking:submit','#',CURRENT_TIMESTAMP),
(1761400000000098506,'批准',1761400000000098501,5,'#','','F','erp:booking:approve','#',CURRENT_TIMESTAMP),
(1761400000000098507,'退回草稿',1761400000000098501,6,'#','','F','erp:booking:reject','#',CURRENT_TIMESTAMP),
(1761400000000098508,'取消预约',1761400000000098501,7,'#','','F','erp:booking:cancel','#',CURRENT_TIMESTAMP),
(1761400000000098510,'历史',1761400000000098501,9,'#','','F','erp:booking:history','#',CURRENT_TIMESTAMP),
(1761400000000098511,'全域审计查看',1761400000000098501,10,'#','','F','erp:booking:audit','#',CURRENT_TIMESTAMP);
