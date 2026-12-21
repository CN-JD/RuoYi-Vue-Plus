package org.dromara.erp.requisition;

import org.dromara.erp.support.model.DocumentModel;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.sql.*;
import java.util.*;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;

/** Compare the packaged mapping with the actual migration, without parsing SQL text. */
final class ModelAssertions {
    private ModelAssertions() {}

    static void verify(Connection db, String name, DocumentModel model, Map<String, Class<?>> records) throws Exception {
        var json = JsonMapper.builder().build();
        var definition = json.readTree(new ClassPathResource("models/" + name + ".application.json").getContentAsByteArray());
        var storage = json.readTree(new ClassPathResource("models/" + name + ".storage.json").getContentAsByteArray());
        var root = definition.at("/application/root").asString();
        var entities = definition.path("entities");
        var rootKey = model.root().column(entities.path(root).path("key").asString());
        for (var entry : entities.properties()) {
            var entity = entry.getValue();
            String key = entry.getKey();
            var physical = storage.path("entities").path(key);
            var columns = physical.path("columns");
            var components = Arrays.stream(records.get(key).getRecordComponents())
                .map(c -> c.getName()).collect(Collectors.toSet());
            assertEquals(components, columns.propertyNames(), key);
            var expected = new HashSet<String>();
            physical.path("managed").values().forEach(v -> expected.add(v.asString()));
            columns.values().forEach(v -> expected.add(v.asString()));
            String table = physical.path("table").asString();
            var metadata = db.getMetaData();
            String dbTable = metadata.storesUpperCaseIdentifiers() ? table.toUpperCase(Locale.ROOT) : table;
            var pk = new ArrayList<String>();
            try (var keys = metadata.getPrimaryKeys(db.getCatalog(), null, dbTable)) {
                while (keys.next()) pk.add(lower(keys, "COLUMN_NAME"));
            }
            assertEquals(List.of(columns.path(entity.path("key").asString()).asString()), pk, table);
            Map<String, List<String>> unique = new HashMap<>();
            try (var indexes = metadata.getIndexInfo(db.getCatalog(), null, dbTable, true, false)) {
                while (indexes.next()) {
                    if (indexes.getString("COLUMN_NAME") != null)
                        unique.computeIfAbsent(indexes.getString("INDEX_NAME"), n -> new ArrayList<>()).add(lower(indexes,"COLUMN_NAME"));
                }
            }
            if (!root.equals(key)) {
                var link = entities.path(root).path("collections").properties().stream()
                    .filter(e -> key.equals(e.getValue().path("entity").asString())).findFirst().orElseThrow();
                var child = model.child(link.getKey());
                expected.add(child.foreignKey());
                try (var fk = metadata.getImportedKeys(db.getCatalog(), null, dbTable)) {
                    assertTrue(fk.next(), table);
                    assertEquals(child.foreignKey(), lower(fk,"FKCOLUMN_NAME"));
                    assertEquals(model.root().name(), lower(fk,"PKTABLE_NAME"));
                    assertEquals(rootKey, lower(fk,"PKCOLUMN_NAME"));
                }
                if (child.orderColumn() != null)
                    assertTrue(unique.containsValue(List.of(child.foreignKey(),child.orderColumn())), unique.toString());
            }
            try (var statement = db.createStatement(); var rows = statement.executeQuery("SELECT * FROM " + table + " WHERE 1=0")) {
                var info = rows.getMetaData();
                var actual = new HashSet<String>();
                for (int i = 1; i <= info.getColumnCount(); i++) actual.add(info.getColumnName(i).toLowerCase(Locale.ROOT));
                assertEquals(expected, actual, table);
                for (var field : columns.properties()) {
                    String column = field.getValue().asString();
                    JsonNode spec = entity.path("fields").path(field.getKey());
                    int index = rows.findColumn(column);
                    int type = switch (spec.path("type").asString()) {
                        case "id" -> Types.BIGINT;
                        case "integer" -> Types.INTEGER;
                        case "string", "state" -> Types.VARCHAR;
                        case "date" -> Types.DATE;
                        case "datetime" -> Types.TIMESTAMP;
                        default -> throw new AssertionError(field);
                    };
                    assertEquals(type, info.getColumnType(index), column);
                    assertEquals(spec.path("nullable").asBoolean(false), info.isNullable(index) == ResultSetMetaData.columnNullable, column);
                    if (spec.has("maxLength")) assertTrue(info.getPrecision(index) >= spec.path("maxLength").asInt(), column);
                    if (spec.path("unique").asBoolean(false)) assertTrue(unique.containsValue(List.of(column)), column);
                }
            }
        }
    }

    private static String lower(ResultSet rs, String label) throws SQLException {
        return rs.getString(label).toLowerCase(Locale.ROOT);
    }
}
