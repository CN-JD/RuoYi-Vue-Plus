package org.dromara.erp.center;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import cn.dev33.satoken.stp.StpUtil;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.exception.ServiceException;
import org.dromara.common.satoken.utils.LoginHelper;
import org.dromara.workflow.api.DocumentApproval;
import org.dromara.system.api.ApproverDirectory.Person;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static org.dromara.erp.center.AppDefinition.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly=true)
public class ApplicationService {
    private final NativeApplications extensions;
    private final JdbcTemplate db;
    private final PurchaseBudget budgets;
    private final List<RequestEffect> effects;
    private final ObjectProvider<DocumentApproval> engine;

    @org.springframework.beans.factory.annotation.Value("${ai.app-design.port:0}") private int designPort;
    public record App(String code,int revision,int active,AppDefinition draft,AppDefinition live,boolean builtIn) {}
    public record Release(int version,AppDefinition config,Long graph,String operator,String time) {}
    public record Change(int previous,int version,String operator,String time) {}
    public record Editor(App app,List<NativeApplications.Profile> profiles,List<Person> people,List<Release> releases,List<Change> changes,boolean localDesign) {}
    public record Edit(int revision,AppDefinition definition) {}

    List<App> list(boolean manage) {
        return db.query("""
            SELECT a.*,r.definition FROM biz_application a LEFT JOIN biz_release r
            ON r.code=a.code AND r.version=a.active_version ORDER BY a.updated_at DESC,a.code
            """,(rs,i)->new App(rs.getString("code"),rs.getInt("revision"),rs.getInt("active_version"),
                manage?read(rs.getString("draft")):null,read(rs.getString("definition")),extensions.contains(rs.getString("code"))))
            .stream().filter(a->manage || a.active>0).toList();
    }

    App app(String code, boolean lock) {
        var rows=db.query("SELECT * FROM biz_application WHERE code=?"+(lock?" FOR UPDATE":""),
            (rs,i)->new App(code,rs.getInt("revision"),rs.getInt("active_version"),read(rs.getString("draft")),null,
                extensions.contains(code)),code);
        check(!rows.isEmpty(),"应用不存在");
        return rows.getFirst();
    }

    private Release release(java.sql.ResultSet rs,int i) throws java.sql.SQLException {
        return new Release(rs.getInt("version"),read(rs.getString("definition")),rs.getObject("graph_id",Long.class),
            rs.getString("published_by"),rs.getString("published_at"));
    }

    Release version(String code,int v) {
        var rows=db.query("SELECT * FROM biz_release WHERE code=? AND version=?",this::release,code,v);
        check(rows.size()==1,"应用版本不存在");
        return rows.getFirst();
    }

    Editor editor(String code) {
        var app=app(code,false);
        var releases=db.query("SELECT * FROM biz_release WHERE code=? ORDER BY version DESC",this::release,code);
        var changes=db.query("SELECT * FROM biz_release_log WHERE code=? ORDER BY revision DESC",
            (rs,i)->new Change(rs.getInt("previous_version"),rs.getInt("version"),rs.getString("operator_name"),rs.getString("changed_at")),code);
        return new Editor(app,extensions.profiles(code),extensions.people(code),releases,changes,designPort>0);
    }

    @Transactional
    public String create(String title) {
        label(title,40);
        String code="app"+UUID.randomUUID().toString().replace("-","").substring(0,10);
        var draft=new AppDefinition(title,"",List.of(),0,"业务审批",List.of(),true,true,null,null);
        db.update("INSERT INTO biz_application(code,draft,updated_by) VALUES(?,?,?)",code,draft.encode(),LoginHelper.getUsername());
        return code;
    }

    /** Seed on explicit manager action only, without changing any deployed release. */
    @Transactional
    public void registerNative() {
        for(String code:db.queryForList("SELECT document_type FROM erp_document_release ORDER BY document_type FOR UPDATE",String.class)) {
            if(!extensions.contains(code) || db.queryForObject("SELECT COUNT(*) FROM biz_application WHERE code=?",Integer.class,code)>0) continue;
            int active=extensions.current(code);
            var profiles=extensions.profiles(code);
            var selected=profiles.stream().filter(p->p.number()==active).findFirst();
            var draft=selected.orElse(profiles.getLast());
            db.update("INSERT INTO biz_application(code,draft,active_version,updated_by) VALUES(?,?,?,?)",
                code,draft.config().encode(),selected.isPresent()?1:0,LoginHelper.getUsername());
            if(selected.isPresent()) insert(code,1,draft.config(),Long.valueOf(draft.graph()));
        }
    }

    private void insert(String code,int version,AppDefinition d,Long graph) {
        db.update("INSERT INTO biz_release(code,version,definition,graph_id,published_by) VALUES(?,?,?,?,?)",
            code,version,d.encode(),graph,LoginHelper.getUsername());
    }

    private void validate(String code,AppDefinition definition) {
        check(definition!=null,"缺少定义");
        var people=extensions.people(code);
        check(!people.isEmpty(),"缺少具备业务权限的有效审批人");
        var eligible=new HashSet<String>();
        people.forEach(p->eligible.add(p.id()));
        var base=extensions.contains(code)?extensions.profiles(code).stream()
            .filter(t->t.number()==definition.nativeVersion()).findFirst()
            .orElseThrow(()->new ServiceException("未部署的原生版本")).config():null;
        definition.validate(base,eligible);
    }

    public String review(String code,Edit edit) {
        check(app(code,false).revision()==edit.revision,"配置已变更，请重新打开");
        validate(code,edit.definition);
        String ticket=UUID.randomUUID().toString();
        var session=StpUtil.getTokenSession();
        session.set("app-review:"+code,ticket+"|"+edit.revision+"|"+edit.definition.encode());
        return ticket;
    }

    @Transactional
    public void save(String code,Edit edit,boolean publish,String confirmation) {
        var app=app(code,true);
        check(app.revision==edit.revision,"配置已变更，请重新打开");
        var d=edit.definition;
        validate(code,d);
        if(!publish) {
            db.update("UPDATE biz_application SET draft=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP,updated_by=? WHERE code=?",
                d.encode(),LoginHelper.getUsername(),code);
            return;
        }
        String key="app-review:"+code;
        var session=StpUtil.getTokenSession();
        check(confirmation!=null && (confirmation+"|"+edit.revision+"|"+d.encode()).equals(session.get(key)),
            "发布内容未确认或已变化，请重新核对");
        session.delete(key);
        int next=db.queryForObject("SELECT COALESCE(MAX(version),0)+1 FROM biz_release WHERE code=?",Integer.class,code);
        long graph;
        if(app.builtIn) {
            graph=Long.parseLong(extensions.profiles(code).stream().filter(p->p.number()==d.nativeVersion()).findFirst().orElseThrow().graph());
        } else {
            graph=IdWorker.getId();
            var binding=binding(code,next,graph);
            String title=d.title()+" V"+next;
            if (d.planned()==null) engine.getObject().deploy(binding,title,d.stage());
            else engine.getObject().deploy(binding,title,ReviewPlan.graph(d));
        }
        insert(code,next,d,graph);
        if (!app.builtIn) {
            budgets.bind(code,next,d);
            for (var effect : effects) effect.bind(code, next, d);
        }
        activate(app,next,d);
    }

    static DocumentApproval.Binding binding(String code,int version,long graph) {
        return new DocumentApproval.Binding(code,version,"managed_app_"+graph,graph,"apply","review","/erp/apps");
    }

    @Transactional
    public void rollback(String code,int revision,int target) {
        var app=app(code,true);
        check(app.revision==revision && app.active!=target,"版本已变更或已生效，请刷新");
        var d=version(code,target).config;
        validate(code,d);
        if (!app.builtIn) {
            for (var effect : effects) effect.checkActivation(code, target);
        }
        activate(app,target,d);
    }

    private void activate(App app,int target,AppDefinition d) {
        if(app.builtIn) {
            if (app.active > 0) {
                int installed = extensions.current(app.code);
                check(installed == version(app.code,app.active).config.nativeVersion(),
                    "原生版本已在中心外切换，请先核对发布指针");
            }
            extensions.activate(app.code,d);
        }
        db.update("UPDATE biz_application SET active_version=?,draft=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP,updated_by=? WHERE code=?",
            target,d.encode(),LoginHelper.getUsername(),app.code);
        db.update("INSERT INTO biz_release_log(code,revision,previous_version,version,operator_name) VALUES(?,?,?,?,?)",
            app.code,app.revision+1,app.active,target,LoginHelper.getUsername());
    }
}
