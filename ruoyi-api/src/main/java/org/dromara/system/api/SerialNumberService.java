package org.dromara.system.api;

/** 按规则取号。号码独立提交，调用方回滚不会回收。 */
public interface SerialNumberService {
    String next(String code);
}
