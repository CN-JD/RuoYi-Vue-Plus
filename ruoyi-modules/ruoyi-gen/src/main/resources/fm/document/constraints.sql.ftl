-- Preview only. Compare existing constraints before appending a migration.
ALTER TABLE ${detail.tableName} ADD FOREIGN KEY (${foreignKey}) REFERENCES ${header.tableName}(id);
