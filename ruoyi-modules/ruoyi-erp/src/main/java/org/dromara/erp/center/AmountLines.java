package org.dromara.erp.center;

import java.math.BigDecimal;
import java.util.*;
import java.util.regex.Pattern;
import static org.dromara.erp.center.AppDefinition.check;

record AmountLines(List<Row> rows, long cents) {
    String total() { return BigDecimal.valueOf(cents,2).toPlainString(); }
    record Row(String item, String amount) {}
    static final Pattern MONEY=Pattern.compile("(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?");

    static AmountLines parse(String label,Object input) {
        check(input instanceof List<?>,label+"需要明细数组");
        var entries=(List<?>)input;
        check(!entries.isEmpty() && entries.size()<=100,label+"请填写 1 至 100 行");
        var rows=new ArrayList<Row>();
        long cents=0;
        for(Object entry:entries) {
            String path=label+"第"+(rows.size()+1)+"行";
            check(entry instanceof Map<?,?>,path+"格式错误");
            var row=(Map<?,?>)entry;
            check(row.size()==2 && row.get("item") instanceof String && row.get("amount") instanceof String,
                path+"仅接受项目和金额文本");
            String item=((String)row.get("item")).strip();
            String amount=(String)row.get("amount");
            check(!item.isBlank() && item.length()<=100,path+"项目应为 1 至 100 字");
            check(MONEY.matcher(amount).matches(),path+"金额格式错误，最多两位小数");
            var value=new BigDecimal(amount).setScale(2);
            check(value.signum()>0,path+"金额必须大于零");
            cents=Math.addExact(cents,value.movePointRight(2).longValueExact());
            rows.add(new Row(item,value.toPlainString()));
        }
        return new AmountLines(rows,cents);
    }
}
