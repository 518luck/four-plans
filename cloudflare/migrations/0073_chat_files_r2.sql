-- Old inline data stays readable until an R2 write has been verified.
-- New writes leave only empty NOT NULL placeholders in those columns.
CREATE TABLE chat_file_gc (object_key TEXT PRIMARY KEY, due INTEGER NOT NULL);
CREATE INDEX chat_file_gc_due ON chat_file_gc(due);
ALTER TABLE ai_chat_artifacts ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ai_chat_artifacts ADD COLUMN byte_size INTEGER;

ALTER TABLE ai_chat_attachments ADD COLUMN object_key TEXT;
CREATE INDEX attachments_inline ON ai_chat_attachments(object_key) WHERE object_key IS NULL;
CREATE TRIGGER attachments_publish AFTER INSERT ON ai_chat_attachments
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER attachments_replace AFTER UPDATE OF object_key ON ai_chat_attachments
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER attachments_release AFTER DELETE ON ai_chat_attachments
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_attachment_images ADD COLUMN object_key TEXT;
CREATE INDEX attachment_images_inline ON ai_chat_attachment_images(object_key) WHERE object_key IS NULL;
CREATE TRIGGER attachment_images_publish AFTER INSERT ON ai_chat_attachment_images
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER attachment_images_replace AFTER UPDATE OF object_key ON ai_chat_attachment_images
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER attachment_images_release AFTER DELETE ON ai_chat_attachment_images
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_docs ADD COLUMN object_key TEXT;
CREATE INDEX docs_inline ON ai_chat_docs(object_key) WHERE object_key IS NULL;
CREATE TRIGGER docs_publish AFTER INSERT ON ai_chat_docs
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER docs_replace AFTER UPDATE OF object_key ON ai_chat_docs
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER docs_release AFTER DELETE ON ai_chat_docs
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_doc_images ADD COLUMN object_key TEXT;
CREATE INDEX doc_images_inline ON ai_chat_doc_images(object_key) WHERE object_key IS NULL;
CREATE TRIGGER doc_images_publish AFTER INSERT ON ai_chat_doc_images
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER doc_images_replace AFTER UPDATE OF object_key ON ai_chat_doc_images
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER doc_images_release AFTER DELETE ON ai_chat_doc_images
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_doc_versions ADD COLUMN object_key TEXT;
CREATE INDEX doc_versions_inline ON ai_chat_doc_versions(object_key) WHERE object_key IS NULL;
CREATE TRIGGER doc_versions_publish AFTER INSERT ON ai_chat_doc_versions
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER doc_versions_replace AFTER UPDATE OF object_key ON ai_chat_doc_versions
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER doc_versions_release AFTER DELETE ON ai_chat_doc_versions
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_artifacts ADD COLUMN object_key TEXT;
CREATE INDEX artifacts_inline ON ai_chat_artifacts(object_key) WHERE object_key IS NULL;
CREATE TRIGGER artifacts_publish AFTER INSERT ON ai_chat_artifacts
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER artifacts_replace AFTER UPDATE OF object_key ON ai_chat_artifacts
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER artifacts_release AFTER DELETE ON ai_chat_artifacts
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

ALTER TABLE ai_chat_artifact_versions ADD COLUMN object_key TEXT;
CREATE INDEX artifact_versions_inline ON ai_chat_artifact_versions(object_key) WHERE object_key IS NULL;
CREATE TRIGGER artifact_versions_publish AFTER INSERT ON ai_chat_artifact_versions
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER artifact_versions_replace AFTER UPDATE OF object_key ON ai_chat_artifact_versions
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER artifact_versions_release AFTER DELETE ON ai_chat_artifact_versions
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;

-- An edit transfers ownership of the previous immutable object to history.
-- Moving legacy data into R2 doesn't advance the revision.
DROP TRIGGER chat_doc_version;
CREATE TRIGGER chat_doc_version AFTER UPDATE OF revision ON ai_chat_docs
BEGIN
  INSERT INTO ai_chat_doc_versions(id, revision, title, data, updated_at, object_key)
    VALUES (OLD.id, OLD.revision, OLD.title, OLD.data, OLD.updated_at, OLD.object_key);
  DELETE FROM ai_chat_doc_versions WHERE id = OLD.id AND revision <= OLD.revision - 20;
END;

DROP TRIGGER chat_artifact_version;
CREATE TRIGGER chat_artifact_version AFTER UPDATE OF revision ON ai_chat_artifacts
BEGIN
  INSERT INTO ai_chat_artifact_versions(message_id, name, data, object_key)
    VALUES (OLD.message_id, OLD.name, OLD.data, OLD.object_key);
END;

ALTER TABLE ai_chat_skill_files ADD COLUMN object_key TEXT;
CREATE INDEX skill_files_inline ON ai_chat_skill_files(object_key) WHERE object_key IS NULL;
CREATE TRIGGER skill_files_publish AFTER INSERT ON ai_chat_skill_files
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER skill_files_replace AFTER UPDATE OF object_key ON ai_chat_skill_files
WHEN NEW.object_key IS NOT NULL BEGIN
  DELETE FROM chat_file_gc WHERE object_key = NEW.object_key;
END;
CREATE TRIGGER skill_files_release AFTER DELETE ON ai_chat_skill_files
WHEN OLD.object_key IS NOT NULL BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;
