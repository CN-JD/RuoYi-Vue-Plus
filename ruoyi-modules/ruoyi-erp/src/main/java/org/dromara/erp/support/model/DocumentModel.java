package org.dromara.erp.support.model;

import org.dromara.common.core.exception.ServiceException;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** 编译部署包内的模型。仅解析表列、关系和字段来源，不接受请求提供的 SQL 或属性名。 */
public final class DocumentModel {
    private static final JsonMapper JSON = JsonMapper.builder().build();

    public record Table(String name, Map<String, String> columns) {
        private static final Pattern FIELD = Pattern.compile("\\{(\\w+)}");
        public Table {
            identifier(name);
            columns.forEach((field, column) -> {
                identifier(field);
                identifier(column);
            });
            columns = Map.copyOf(columns);
            check(new HashSet<>(columns.values()).size() == columns.size(), name + ": duplicate column");
        }

        public String column(String field) {
            return Objects.requireNonNull(columns.get(field), name + ": unknown field " + field);
        }

        public String projection() {
            return columns.entrySet().stream()
                .map(e -> e.getValue() + " AS " + e.getKey()).collect(Collectors.joining(","));
        }

        /** 仅用于原生适配器的常量 SQL 模板。值仍使用 JDBC 参数绑定。 */
        public String bind(String template) {
            return FIELD.matcher(template).replaceAll(match -> column(match.group(1)));
        }
    }

    public record Child(Table table, String foreignKey, String orderColumn, int minimum, int maximum) {}

    private final Map<String, Child> children = new LinkedHashMap<>();
    private final Table root;
    private final JsonNode definition;
    private final List<String> rowActions;

    public static DocumentModel require(Map<Integer, DocumentModel> versions, int version) {
        var model = versions.get(version);
        if (model == null) throw new ServiceException("未部署该单据定义版本");
        return model;
    }

    public static Map<Integer, DocumentModel> releases(String name) {
        identifier(name);
        var versions = new TreeMap<Integer, DocumentModel>();
        var contract = read(name, "contract");
        var storage = read(name, "storage");
        for (var entry : read(name, "releases").properties()) {
            int version = Integer.parseInt(entry.getKey());
            check(version == versions.size() + 1, "release sequence");
            versions.put(version, new DocumentModel(entry.getValue(), contract, storage));
        }
        check(read(name, "application").equals(versions.get(1).definition), "baseline drift");
        return Map.copyOf(versions);
    }

    public static Map<Integer, org.dromara.workflow.api.DocumentApproval.Binding> approvals(String name, Set<Integer> graphStarts) {
        identifier(name);
        var starts = new TreeSet<>(graphStarts);
        int last = read(name, "releases").size();
        check(!starts.isEmpty() && starts.first() > 0 && starts.last() <= last, "invalid approval range");
        var bindings = new TreeMap<Integer, org.dromara.workflow.api.DocumentApproval.Binding>();
        for (var node : read(name, "approval")) {
            var binding = JSON.treeToValue(node, org.dromara.workflow.api.DocumentApproval.Binding.class);
            check(name.equals(binding.type()) && binding.version() == starts.first() + bindings.size()
                && binding.flowCode().startsWith("managed_") && bindings.put(binding.version(), binding) == null, "approval binding");
        }
        check(bindings.size() == last - starts.first() + 1, "missing approval binding");
        for (var b : bindings.values()) {
            var graph = bindings.get(starts.floor(b.version()));
            check(graph.definitionId() == b.definitionId() && graph.flowCode().equals(b.flowCode())
                && graph.applicationNode().equals(b.applicationNode()) && graph.reviewNode().equals(b.reviewNode())
                && graph.path().equals(b.path()), "approval graph drift");
        }
        return Map.copyOf(bindings);
    }

    public static DocumentModel load(String name) {
        identifier(name);
        return new DocumentModel(read(name, "application"), read(name, "contract"), read(name, "storage"));
    }

    private static JsonNode read(String name, String part) {
        var resource = new ClassPathResource("models/" + name + "." + part + ".json");
        try (var input = resource.getInputStream()) {
            return JSON.readTree(input);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private DocumentModel(JsonNode app, JsonNode contract, JsonNode storage) {
        definition = app;
        var actions = new ArrayList<String>();
        for (var entry : app.at("/lifecycle/actions").properties()) {
            if (!entry.getValue().path("create").asBoolean(false)) actions.add(entry.getKey());
        }
        rowActions = List.copyOf(actions);
        String id = app.at("/application/id").asString();
        String rootName = app.at("/application/root").asString();
        check("0.2".equals(app.path("formatVersion").asString()), "formatVersion");
        check(id.equals(storage.path("applicationId").asString()) && id.equals(contract.path("applicationId").asString())
            && rootName.equals(contract.path("root").asString()), "application");
        var entities = app.path("entities");
        check(entities.propertyNames().equals(storage.path("entities").propertyNames()), "entities");
        Map<String, Table> tables = new LinkedHashMap<>();
        Set<String> resources = new HashSet<>();
        storage.path("external").values().forEach(e -> resources.add(e.path("resource").asString()));
        for (var entity : entities.properties()) {
            String name = entity.getKey();
            var physical = storage.path("entities").path(name);
            var columns = new LinkedHashMap<String, String>();
            physical.path("columns").properties().forEach(e -> columns.put(e.getKey(), e.getValue().asString()));
            var fields = entity.getValue().path("fields");
            Set<String> persisted = new HashSet<>();
            for (var field : fields.properties()) {
                boolean computed = "authorization".equals(field.getValue().path("source").asString());
                check(computed == field.getValue().path("transient").asBoolean(false), name + "." + field.getKey() + ": transient");
                if (!computed) persisted.add(field.getKey());
            }
            check(persisted.equals(columns.keySet()), name + ": field/column mismatch");
            var table = new Table(physical.path("table").asString(), columns);
            for (var managed : physical.path("managed").values()) {
                check(!columns.containsValue(managed.asString()), name + ": managed column " + managed);
            }
            check(resources.add(table.name()), name + ": resource already owned");
            tables.put(name, table);
        }
        for (var entity : contract.path("sources").properties()) {
            var fields = entities.path(entity.getKey()).path("fields");
            for (var source : entity.getValue().properties()) {
                check(source.getValue().equals(fields.path(source.getKey()).path("source")),
                    entity.getKey() + "." + source.getKey() + ": source");
            }
        }
        root = Objects.requireNonNull(tables.get(rootName));
        var collections = entities.path(rootName).path("collections");
        check(collections.propertyNames().equals(storage.path("collections").propertyNames())
            && collections.propertyNames().equals(contract.path("collections").propertyNames()), "collections");
        for (var entry : collections.properties()) {
            var collection = entry.getValue();
            String key = entry.getKey();
            String target = collection.path("entity").asString();
            check(target.equals(contract.path("collections").path(key).asString()) && !target.equals(rootName)
                && "exclusive".equals(collection.path("ownership").asString())
                && "replaceAll".equals(collection.path("write").asString()), key + ": collection ownership");
            var table = Objects.requireNonNull(tables.get(target), target);
            String fk = storage.path("collections").path(key).path("foreignKey").asString();
            identifier(fk);
            check(!table.columns().containsValue(fk), key + ": parent key cannot be a field");
            var order = collection.path("orderBy");
            children.put(key, new Child(table, fk, order.isMissingNode() ? null : table.column(order.asString()),
                collection.path("minItems").asInt(), collection.path("maxItems").asInt()));
        }
    }

    public List<String> rowActions() { return rowActions; }

    public Table root() { return root; }

    public Child child(String name) { return Objects.requireNonNull(children.get(name), name); }

    /** Native input records must agree with the declared input projection plus transport keys. */
    public void verifyInput(String entity, Class<? extends Record> command, String... transport) {
        Set<String> expected = new HashSet<>(List.of(transport));
        for (var field : definition.path("entities").path(entity).path("fields").properties()) {
            if ("input".equals(field.getValue().path("source").asString())) expected.add(field.getKey());
        }
        var actual = Arrays.stream(command.getRecordComponents()).map(c -> c.getName()).collect(Collectors.toSet());
        check(expected.equals(actual), entity + ": input projection differs from " + command.getName());
    }

    /** Fixed transitions only. Outcome-based actions must bind a native outcome resolver. */
    public record Transition(Set<String> sources, String target, String input, String guard, Set<String> nonBlank, Map<String,String> outcomes) {
        public String next(String status) {
            check(outcomes.isEmpty(), "missing native outcome");
            return "$same".equals(target) ? status : target;
        }
    }

    public Transition transition(String key) {
        return transition(key, Set.of());
    }

    public Transition transition(String key, Set<String> expectedOutcomes) {
        var lifecycle = definition.path("lifecycle");
        var action = lifecycle.path("actions").path(key);
        var states = lifecycle.path("states").propertyNames();
        var sources = new HashSet<String>();
        for (var source : action.path("from")) sources.add(source.asString());
        boolean create = action.path("create").asBoolean(false);
        check(create == sources.isEmpty() && states.containsAll(sources), key + ": sources");
        var to = action.path("to");
        Map<String,String> outcomes = new HashMap<>();
        String target = null;
        if (expectedOutcomes.isEmpty()) {
            check(to.isString(), key + ": native outcome required");
            target = to.asString();
            check(states.contains(target) || (!create && "$same".equals(target)), key + ": target");
        } else {
            var branches = to.path("byOutcome");
            check(!create && to.size() == 1 && branches.propertyNames().equals(expectedOutcomes), key + ": outcomes");
            for (var branch : branches.properties()) {
                check(states.contains(branch.getValue().asString()), key + ": outcome target");
                outcomes.put(branch.getKey(), branch.getValue().asString());
            }
        }
        var guard = action.path("guard");
        check(create ? guard.isMissingNode() : guard.size() == 1, key + ": guard");
        String binding = create ? "create" : guard.has("role") ? "role:" + guard.path("role").asString()
            : "policy:" + guard.path("policy").asString();
        var required = new HashSet<String>();
        for (var field : action.path("requireNonBlank")) required.add(field.asString());
        return new Transition(Set.copyOf(sources), target, action.path("input").asString(), binding, Set.copyOf(required), Map.copyOf(outcomes));
    }

    public String value(String pointer) { return definition.at(pointer).asString(); }

    public int number(String pointer) { return definition.at(pointer).asInt(); }

    private static void identifier(String name) {
        check(name.matches("[a-zA-Z_][a-zA-Z_0-9]*"), "invalid identifier: " + name);
    }

    private static void check(boolean valid, String path) {
        if (!valid) throw new IllegalStateException("Invalid storage mapping: " + path);
    }
}
