package org.dromara.system.serial.domain;

import com.baomidou.mybatisplus.annotation.*;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.io.Serial;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.mybatis.core.domain.BaseEntity;

@Data
@EqualsAndHashCode(callSuper = true)
@TableName("sys_serial_rule")
public class SerialRule extends BaseEntity {

    @Serial
    private static final long serialVersionUID = 1L;

    @TableId(type = IdType.INPUT)
    private String code;

    private String name;

    private String prefix;

    private Cycle cycle;

    private Integer width;

    private Long initialValue;

    private Long incrementBy;

    private Boolean enabled;

    @TableField(updateStrategy = FieldStrategy.NEVER)
    private String lastPeriod;

    @TableField(updateStrategy = FieldStrategy.NEVER)
    private Long issuedValue;

    public enum Cycle { NONE, YEAR, MONTH, DAY }

    public record Candidate(String periodKey, long value, String number) {}

    public boolean sameFormat(SerialRule rule) {
        return prefix.equals(rule.prefix) && cycle == rule.cycle && width.equals(rule.width)
            && initialValue.equals(rule.initialValue) && incrementBy.equals(rule.incrementBy);
    }

    /** 预览使用未携带计数的规则，实际发号使用锁定后读取的状态。 */
    public Candidate candidate(LocalDate date) {
        String period = switch (cycle) {
            case NONE -> "0";
            case YEAR -> date.format(DateTimeFormatter.ofPattern("uuuu"));
            case MONTH -> date.format(DateTimeFormatter.ofPattern("uuuuMM"));
            case DAY -> date.format(DateTimeFormatter.BASIC_ISO_DATE);
        };
        if (lastPeriod != null && period.compareTo(lastPeriod) < 0) {
            throw new ServiceException("当前日期早于最近发号周期");
        }
        long value = period.equals(lastPeriod) ? issuedValue + incrementBy : initialValue;
        String digits = Long.toString(value);
        if (digits.length() > width) {
            throw new ServiceException("流水号超出设定位数");
        }
        String number = prefix + (cycle == Cycle.NONE ? "" : period) + "0".repeat(width - digits.length()) + digits;
        return new Candidate(period, value, number);
    }
}
