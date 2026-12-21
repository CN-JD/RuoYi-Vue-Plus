package org.dromara.gen.util;

import org.dromara.gen.domain.GenTable;
import org.dromara.gen.domain.GenTableColumn;

import tools.jackson.databind.JsonNode;
import java.util.*;
import java.util.stream.Collectors;

/** Two-table document preview. The caller chooses an isolated output directory. */
public final class DocumentTemplates {
    private DocumentTemplates() {}

    public static Map<String, String> render(GenTable header, GenTable detail, String foreignKey, List<String> actions, JsonNode definition) {
        var lifecycle = definition.path("lifecycle");
        var declared = new HashSet<>(lifecycle.path("actions").propertyNames());
        declared.removeAll(Set.of("add","edit"));
        if (actions.isEmpty() || new HashSet<>(actions).size() != actions.size()
            || !declared.equals(new HashSet<>(actions))
            || actions.stream().anyMatch(action -> !action.matches("[a-z][A-Za-z0-9]*"))) {
            throw new IllegalArgumentException("Invalid document actions");
        }
        String key = header.getBusinessName();
        String name = header.getClassName();
        if (!key.matches("[a-z][a-zA-Z0-9]*") || !name.matches("[A-Z][a-zA-Z0-9]*")
            || Set.of("id","line_no").contains(foreignKey) || !foreignKey.matches("[a-z_][a-z0-9_]*") || header.getTableName().equals(detail.getTableName())) {
            throw new IllegalArgumentException("Invalid document mapping");
        }
        require(header, "id", "version", "status");
        require(detail, "id", foreignKey);
        var ctx = TemplateEngineUtils.buildContext(header);
        String pkg = "org.dromara.erp." + key.toLowerCase(Locale.ROOT);
        var states = lifecycle.path("states").propertyNames();
        var editable = new ArrayList<String>();
        lifecycle.at("/actions/edit/from").forEach(state -> editable.add(state.asString()));
        if (!states.containsAll(editable) || editable.isEmpty()
            || states.stream().anyMatch(s -> !s.matches("[A-Z][A-Z0-9_]*"))) throw new IllegalArgumentException("Invalid states");
        ctx.put("states", new ArrayList<>(states));
        ctx.put("editable", editable);
        var entities = definition.path("entities");
        var root = entities.path(definition.at("/application/root").asString());
        var collections = root.path("collections");
        if (collections.size()!=1) throw new IllegalArgumentException("Expected one detail table");
        String collection = identifier(collections.propertyNames().iterator().next());
        var link = collections.path(collection);
        ctx.put("collection",collection);
        ctx.put("maximum",link.path("maxItems").asInt());
        ctx.put("headerInputs",fields(root.path("fields"),true));
        ctx.put("lineInputs",fields(entities.path(link.path("entity").asString()).path("fields"),true));
        Map<String,String> commands = new LinkedHashMap<>();
        for (String action : actions) {
            var input = lifecycle.at("/actions/"+action+"/input").asString();
            commands.put(action,fields(lifecycle.path("inputs").path(input).path("fields"),false));
        }
        ctx.put("commands",commands);
        ctx.put("pkg", pkg);
        ctx.put("name", name);
        ctx.put("key", key);
        ctx.put("header", header);
        ctx.put("detail", detail);
        ctx.put("foreignKey", foreignKey);
        ctx.put("actions", List.copyOf(actions));
        var files = new LinkedHashMap<String,String>();
        String base = "main/java/" + pkg.replace('.', '/') + "/";
        for (String suffix : List.of("","Item")) {
            ctx.put("entity", name + suffix);
            ctx.put("table", suffix.isEmpty() ? header : detail);
            files.put(base + name + suffix + ".java", render("Entity.java",ctx));
            files.put(base + name + suffix + "Mapper.java", render("Mapper.java",ctx));
        }
        for (String suffix : List.of("Command","Detail","Service","Controller","Status")) {
            files.put(base + name + suffix + ".java",render(suffix + ".java",ctx));
        }
        for (String view : List.of("index","edit","detail","Items")) {
            files.put("vue/views/erp/" + key + "/" + view + ".vue",render(view + ".vue",ctx));
        }
        files.put("sql/" + key + ".sql",render("constraints.sql",ctx));
        files.put("test/" + name + "Test.java",render("Test.java",ctx));
        files.put(key + "/AGENTS.md",render("AGENTS.md",ctx));
        return files;
    }

    private static String identifier(String key) {
        if (!key.matches("[a-z][A-Za-z0-9]*")) throw new IllegalArgumentException("Invalid input field");
        return key;
    }

    private static String fields(JsonNode fields, boolean aggregate) {
        var components = new StringBuilder();
        for (var entry : fields.properties()) {
            var spec = entry.getValue();
            if (aggregate && !"input".equals(spec.path("source").asString(""))) continue;
            String type = switch (spec.path("type").asString()) {
                case "id" -> "@Positive Long";
                case "string" -> "String";
                case "integer" -> "Integer";
                case "date" -> "java.time.LocalDate";
                default -> throw new IllegalArgumentException("Unsupported input");
            };
            components.append(", ");
            if (spec.path("required").asBoolean(false)) components.append("@NotNull ");
            if (spec.path("nonBlank").asBoolean(false)) components.append("@NotBlank ");
            if (spec.has("maxLength")) components.append("@Size(max=").append(spec.path("maxLength").asInt()).append(") ");
            if (spec.has("min")) components.append("@Min(").append(spec.path("min").asInt()).append(") ");
            if (spec.has("max")) components.append("@Max(").append(spec.path("max").asInt()).append(") ");
            components.append(type).append(" ").append(identifier(entry.getKey()));
        }
        return components.toString();
    }

    private static String render(String template, Map<String,Object> context) {
        return TemplateEngineUtils.getTemplate("fm/document/" + template + ".ftl").render(context);
    }

    private static void require(GenTable table, String... fields) {
        Set<String> names = table.getColumns().stream().map(GenTableColumn::getColumnName).collect(Collectors.toSet());
        if (!names.containsAll(List.of(fields)) || !"id".equals(table.getPkColumn().getColumnName())) {
            throw new IllegalArgumentException("Missing document columns in " + table.getTableName());
        }
    }
}
