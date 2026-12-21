package ${pkg};

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Update;

public interface ${entity}Mapper extends BaseMapper<${entity}> {
<#if entity == name>
    @Update("UPDATE ${table.tableName} SET status=<#noparse>#{next}, version=version+1 WHERE id=#{id} AND status=#{expected} AND version=#{version}</#noparse>")
    int transition(long id, int version, String expected, String next);
</#if>
}
