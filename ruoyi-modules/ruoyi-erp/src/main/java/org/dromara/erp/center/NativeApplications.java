package org.dromara.erp.center;

import java.util.*;
import java.io.IOException;
import lombok.RequiredArgsConstructor;
import org.dromara.system.api.UserGroupService;
import org.dromara.system.api.ApproverDirectory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.dromara.erp.center.AppDefinition.*;

/** Registered extensions supply immutable schemas and a maximum reviewer scope. */
@Component
@RequiredArgsConstructor
public class NativeApplications {
    private final JdbcTemplate db;
    private final UserGroupService groups;
    private final ApproverDirectory directory;
    private static final Map<String,String> GROUPS=Map.of(
        "requisition","ERP_APPROVER", "loan","LOAN_REVIEWER",
        "booking","BOOKING_REVIEWER", "stocktake","STOCKTAKE_REVIEWER");

    boolean contains(String code) { return GROUPS.containsKey(code); }

    List<ApproverDirectory.Person> people(String code) {
        if (!contains(code)) return directory.eligible("biz:apps:review");
        var members=new HashSet<>(groups.activeMemberIds(GROUPS.get(code)));
        return directory.eligible("erp:"+code+":approve").stream()
            .filter(p -> members.contains(Long.valueOf(p.id()))).toList();
    }

    public record Profile(int number, String flow, String graph, AppDefinition config) {}

    List<Profile> profiles(String code) {
        if (!contains(code)) return List.of();
        try {
            var releases=JSON.readTree(new ClassPathResource("models/"+code+".releases.json").getContentAsByteArray());
            var graphs=JSON.readTree(new ClassPathResource("models/"+code+".approval.json").getContentAsByteArray());
            List<Profile> result=new ArrayList<>();
            for(var graph:graphs) {
                int v=graph.get("version").asInt();
                var model=releases.get(String.valueOf(v));
                var app=model.get("application");
                var root=model.get("entities").get(app.get("root").asString());
                List<Field> fields=new ArrayList<>();
                for(var node:model.at("/views/form/fields")) {
                    String key=node.asString();
                    var item=root.get("fields").get(key);
                    boolean table=item==null;
                    if (table) item=root.get("collections").get(key);
                    fields.add(new Field(key,item.get("label").asString(),table?"table":item.get("type").asString(),
                        table || item.path("required").asBoolean(false),List.of()));
                }
                var approve=model.at("/lifecycle/actions/approve");
                result.add(new Profile(v,graph.get("flowCode").asString(),graph.get("definitionId").asString(),
                    new AppDefinition(app.get("label").asString(),"",fields,v,approve.get("label").asString(),
                        List.of(),!approve.path("requireNonBlank").isEmpty(),true,null,null)));
            }
            return result;
        } catch (IOException ex) { throw new IllegalStateException(ex); }
    }

    int current(String code) {
        return db.queryForObject("SELECT active_version FROM erp_document_release WHERE document_type=?",Integer.class,code);
    }

    void activate(String code, AppDefinition definition) {
        var profile=profiles(code).stream().filter(t->t.number==definition.nativeVersion()).findFirst().orElseThrow();
        check(db.queryForObject("""
            SELECT COUNT(*) FROM flow_definition WHERE id=? AND flow_code=? AND is_publish=1
            AND activity_status=1 AND del_flag='0'
            """,Integer.class,profile.graph,profile.flow)==1, "流程尚未部署或不可用");
        check(db.update("UPDATE erp_document_release SET active_version=?,revision=revision+1 WHERE document_type=?",
            profile.number,code)==1, "未注册原生应用");
    }

    public record Layout(String title, String description, List<Field> fields) {}
    Layout layout(String code, Long document) {
        check(contains(code), "未知原生应用");
        List<String> results=document==null
            ? db.queryForList("""
                SELECT r.definition FROM biz_application a JOIN biz_release r
                ON a.code=r.code AND a.active_version=r.version WHERE a.code=?
                """,String.class,code)
            : db.queryForList("""
                SELECT r.definition FROM biz_document_binding b JOIN biz_release r
                ON b.code=r.code AND b.version=r.version WHERE b.code=? AND b.document_id=?
                """,String.class,code,document);
        if (results.isEmpty()) return null;
        var d=read(results.getFirst());
        return new Layout(d.title(),d.description(),d.fields());
    }
}
