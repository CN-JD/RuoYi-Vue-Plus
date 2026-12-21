package org.dromara.system.api;

import java.util.Map;

/** 在业务事务内仅记录调用方明确选择的字段。 */
public interface ChangeRecorder {
    void record(String module, String code, String actor, Map<String, String> before, Map<String, String> after);
}
