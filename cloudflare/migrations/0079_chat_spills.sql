-- Complete command output saved for later run_skill inputs. Spills stay
-- separate from deliverables so they never change the reply file limits.
CREATE TABLE ai_chat_spills (
  message_id TEXT NOT NULL REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  object_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  PRIMARY KEY (message_id, name)
);
CREATE TRIGGER spills_publish AFTER INSERT ON ai_chat_spills BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER spills_release AFTER DELETE ON ai_chat_spills BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;
