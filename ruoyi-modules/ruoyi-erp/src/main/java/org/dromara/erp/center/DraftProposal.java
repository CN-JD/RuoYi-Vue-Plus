package org.dromara.erp.center;

import org.dromara.common.core.exception.ServiceException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import static org.dromara.erp.center.AppDefinition.*;

/** The local model sees requirements and field labels only. It cannot write a draft or select users. */
@Service
public class DraftProposal {
    public record Input(int revision, AppDefinition definition, String text) {}
    record Suggestion(String label, String type, Boolean required) {}
    record Initial(List<Suggestion> fields) {}
    record Revision(String label, Boolean required) {}

    private final JsonMapper json = JsonMapper.builder()
        .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final ApplicationService apps;
    private final int port;
    private final String key;

    public DraftProposal(ApplicationService apps, @Value("${ai.app-design.port:0}") int port,
                         @Value("${ai.app-design.key:}") String key) {
        this.apps=apps;
        this.port=port;
        this.key=key;
    }

    public List<Field> suggest(String code, Input input) {
        check(port>0 && port<=65535 && !key.isBlank(),"未启用本机设计模型，请使用手工设计");
        var editor=apps.editor(code);
        var d=input.definition();
        check(!editor.app().builtIn() && d!=null && d.canvas()==null && d.steps()==null && d.nativeVersion()==0,
            "仅支持常规单级审批");
        check(editor.app().revision()==input.revision(),"草稿已变化，请重新打开");
        check(d.fields()!=null && d.fields().size()<=40 && input.text()!=null && !input.text().isBlank()
            && input.text().length()<=800,"请提供有效的设计需求");
        var eligible=new HashSet<String>();
        editor.people().forEach(p->eligible.add(p.id()));
        check(d.reviewers()!=null && !d.reviewers().isEmpty() && eligible.containsAll(d.reviewers()),"请指定有效审批人");
        if(!d.fields().isEmpty()) d.validate(null,eligible);
        var labels=d.fields().stream().map(Field::label).toList();
        var body=json.writeValueAsString(Map.of("text",input.text(),"labels",labels));
        var req=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/proposal"))
            .header("Authorization","Bearer "+key).header("Content-Type","application/json")
            .timeout(Duration.ofSeconds(100)).POST(HttpRequest.BodyPublishers.ofString(body)).build();
        try {
            var response=client.send(req,HttpResponse.BodyHandlers.ofString());
            check(response.statusCode()==200,"本机模型未能生成建议，请重试或手工修改");
            var fields=merge(d.fields(), input.text(), response.body());
            new AppDefinition(d.title(),d.description(),fields,0,d.stage(),d.reviewers(),d.opinionRequired(),
                d.allowReturn(),null,null).validate(null,eligible);
            check(apps.app(code,false).revision()==input.revision(),"草稿已变化，请重新打开");
            return fields;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ServiceException("设计已中断");
        } catch (IOException e) {
            throw new ServiceException("本机模型不可用，请保留当前设计并手工修改");
        } catch (tools.jackson.core.JacksonException e) {
            throw new ServiceException("模型返回的建议格式无效");
        }
    }

    List<Field> merge(List<Field> fields, String text, String raw) {
        if (fields.isEmpty()) {
            var result=json.readValue(raw,Initial.class);
            check(result!=null && result.fields()!=null && result.fields().size()<=40,"表单建议无效");
            return result.fields().stream().map(f->{
                check(f!=null && f.label()!=null && text.contains(f.label()) && f.required()!=null &&
                    f.type()!=null && Set.of("text","textarea","date","number","amountLines").contains(f.type()),"字段缺少原文依据或类型不支持");
                return new Field("f"+UUID.randomUUID().toString().replace("-",""),f.label(),f.type(),f.required(),List.of());
            }).toList();
        }
        var change=json.readValue(raw,Revision.class);
        check(change!=null && change.label()!=null && text.contains(change.label()) && change.required()!=null
            && fields.stream().anyMatch(f->f.label().equals(change.label()) && f.required()!=change.required()),
            "请指定一个现有字段并改变其必填规则");
        return fields.stream().map(f->f.label().equals(change.label()) ?
            new Field(f.key(),f.label(),f.type(),change.required(),f.options()) : f).toList();
    }
}
