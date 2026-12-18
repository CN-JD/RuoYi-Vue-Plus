package org.dromara.system.datachange.service.impl;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.common.mybatis.core.query.QueryBuilder;
import org.dromara.system.datachange.domain.DataChange;
import org.dromara.system.datachange.domain.bo.DataChangeBo;
import org.dromara.system.datachange.domain.vo.DataChangeVo;
import org.dromara.system.datachange.mapper.DataChangeMapper;
import org.dromara.system.datachange.service.IDataChangeService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class DataChangeServiceImpl implements IDataChangeService {
    private final DataChangeMapper dataChangeMapper;

    @Override
    @Transactional(propagation = Propagation.MANDATORY, rollbackFor = Exception.class)
    public void record(String module, String code, String actor, Map<String, String> before, Map<String, String> after) {
        var fields = new TreeSet<>(before.keySet());
        fields.addAll(after.keySet());
        String action = before.isEmpty() ? "CREATE" : after.isEmpty() ? "DELETE" : "UPDATE";
        for (String field : fields) {
            if (Objects.equals(before.get(field), after.get(field))) {
                continue;
            }
            var change = new DataChange();
            change.setModuleKey(module);
            change.setBizKey(code);
            change.setActor(actor);
            change.setOperation(action);
            change.setFieldName(field);
            change.setOldValue(before.get(field));
            change.setNewValue(after.get(field));
            dataChangeMapper.insert(change);
        }
    }

    @Override
    public PageResult<DataChangeVo> queryPageList(DataChangeBo bo, PageQuery query) {
        var filter = QueryBuilder.lambda(DataChange.class)
            .eqIfText(DataChange::getModuleKey, bo.getModule())
            .eqIfText(DataChange::getBizKey, bo.getCode())
            .orderByDesc(DataChange::getChangeId)
            .build();
        Page<DataChangeVo> page = dataChangeMapper.selectVoPage(query.build(), filter);
        return PageResult.build(page.getRecords(), page.getTotal());
    }
}
