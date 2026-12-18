package org.dromara.system.serial.service.impl;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import java.time.LocalDate;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.core.utils.MapstructUtils;
import org.dromara.common.core.utils.StringUtils;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.common.mybatis.core.query.QueryBuilder;
import org.dromara.system.api.SerialNumberService;
import org.dromara.system.datachange.service.IDataChangeService;
import org.dromara.system.serial.domain.SerialRule;
import org.dromara.system.serial.domain.bo.SerialRuleBo;
import org.dromara.system.serial.domain.vo.SerialRuleVo;
import org.dromara.system.serial.mapper.SerialRuleMapper;
import org.dromara.system.serial.service.ISerialRuleService;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class SerialRuleServiceImpl implements ISerialRuleService, SerialNumberService {
    private final SerialRuleMapper serialRuleMapper;
    private final IDataChangeService changes;

    @Override
    public PageResult<SerialRuleVo> queryPageList(String keyword, PageQuery query) {
        var filter = QueryBuilder.lambda(SerialRule.class)
            .and(StringUtils.isNotBlank(keyword), q -> q.like(SerialRule::getCode, keyword)
                .or().like(SerialRule::getName, keyword))
            .orderByAsc(SerialRule::getCode)
            .build();
        Page<SerialRuleVo> page = serialRuleMapper.selectVoPage(query.build(), filter);
        return PageResult.build(page.getRecords(), page.getTotal());
    }

    @Override
    public String preview(SerialRuleBo bo) {
        return MapstructUtils.convert(bo, SerialRule.class).candidate(LocalDate.now()).number();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void insertByBo(SerialRuleBo bo, String actor) {
        var rule = MapstructUtils.convert(bo, SerialRule.class);
        rule.candidate(LocalDate.now());
        try {
            serialRuleMapper.insert(rule);
        } catch (DuplicateKeyException ex) {
            throw new ServiceException("规则编码已存在");
        }
        changes.record("serial", rule.getCode(), actor, Map.of(), fields(rule));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateByBo(SerialRuleBo bo, String actor) {
        var rule = MapstructUtils.convert(bo, SerialRule.class);
        var old = requireRule(rule.getCode());
        if (old.getIssuedValue() != null && !old.sameFormat(rule)) {
            throw new ServiceException("已发号规则仅允许修改名称和启用状态");
        }
        rule.candidate(LocalDate.now());
        serialRuleMapper.updateById(rule);
        changes.record("serial", rule.getCode(), actor, fields(old), fields(rule));
    }

    private Map<String, String> fields(SerialRule rule) {
        return Map.of("名称", rule.getName(), "前缀", rule.getPrefix(), "周期", rule.getCycle().name(),
            "位数", String.valueOf(rule.getWidth()), "初始值", String.valueOf(rule.getInitialValue()),
            "步长", String.valueOf(rule.getIncrementBy()), "状态", rule.getEnabled() ? "启用" : "停用");
    }

    private SerialRule requireRule(String code) {
        var rule = serialRuleMapper.lock(code);
        if (rule == null) {
            throw new ServiceException("流水号规则不存在");
        }
        return rule;
    }

    /** 独立提交，避免外层业务回滚导致已返回的号码被再次分配。 */
    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW, rollbackFor = Exception.class)
    public String next(String code) {
        var rule = requireRule(code);
        if (!rule.getEnabled()) {
            throw new ServiceException("流水号规则已停用");
        }
        var candidate = rule.candidate(LocalDate.now());
        if (serialRuleMapper.advance(code, candidate.periodKey(), candidate.value()) != 1) {
            throw new ServiceException("流水号更新失败");
        }
        return candidate.number();
    }
}
