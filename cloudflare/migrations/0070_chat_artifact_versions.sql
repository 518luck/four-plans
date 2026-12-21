-- Keep the previous bytes in the same transaction as the edit. ZIP and
-- continuation still read only the current row from ai_chat_artifacts.
CREATE TABLE ai_chat_artifact_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL,
  name TEXT NOT NULL,
  data BLOB NOT NULL,
  replaced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(message_id, name) REFERENCES ai_chat_artifacts(message_id, name) ON DELETE CASCADE
);
CREATE INDEX chat_artifact_history ON ai_chat_artifact_versions(message_id,name,id);
CREATE TRIGGER chat_artifact_version AFTER UPDATE OF data ON ai_chat_artifacts
WHEN OLD.data IS NOT NEW.data
BEGIN
  INSERT INTO ai_chat_artifact_versions(message_id,name,data)
  VALUES (OLD.message_id, OLD.name, OLD.data);
END;
