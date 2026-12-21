package org.dromara.erp.center;

import lombok.RequiredArgsConstructor;
import org.dromara.common.satoken.utils.LoginHelper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;


import java.util.Map;

import static org.dromara.erp.center.AppDefinition.check;

/** Native final-approval effect. Provisioning is outside the application designer's authority. */
@Service
@RequiredArgsConstructor
public class PurchaseBudget {
    private final JdbcTemplate db;

    @Transactional(propagation=Propagation.MANDATORY)
    public void bind(String code,int version,AppDefinition definition) {
        var keys=db.queryForList("SELECT amount_field FROM erp_purchase_budget WHERE code=?",String.class,code);
        if(keys.isEmpty()) return;
        var amounts=definition.fields().stream().filter(f->"amountLines".equals(f.type())).toList();
        check(amounts.size()==1 && keys.getFirst().equals(amounts.getFirst().key()) && amounts.getFirst().required(),
            "采购预算要求保留已绑定的唯一金额明细");
        db.update("INSERT INTO erp_purchase_release(code,version,amount_field) VALUES(?,?,?)",code,version,keys.getFirst());
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void reserve(RequestService.Row row,String field,Map<String,Object> persisted) {
        var lines=AmountLines.parse("采购金额",persisted.get(field));
        long cents=lines.cents();
        int updated=db.update("""
            UPDATE erp_purchase_budget SET available_cents=available_cents-?
            WHERE code=? AND amount_field=? AND available_cents>=?
            """,cents,row.code(),field,cents);
        check(updated==1,"可用预算不足，审批未完成，请退回调整或稍后重试");
        int recorded=db.update("""
            INSERT INTO erp_purchase_hold(request_id,code,release_version,revision,amount_cents,remaining_cents,actor_id)
            SELECT ?,code,?,?,?,available_cents,? FROM erp_purchase_budget WHERE code=? AND amount_field=?
            """,row.id(),row.version(),row.revision()+1,cents,LoginHelper.getUserId(),row.code(),field);
        check(recorded==1,"预算占用记录未保存");
    }
}
