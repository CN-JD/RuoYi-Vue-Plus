package ${pkg};

import java.math.BigDecimal;
import java.util.Date;
import java.time.LocalDate;
import java.time.LocalDateTime;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("${table.tableName}")
public record ${entity}(
<#list table.columns as field>
    <#if field.columnType?lower_case == "date">LocalDate<#else>${field.javaType}</#if> ${field.javaField}<#sep>,</#sep>
</#list>
) {}
