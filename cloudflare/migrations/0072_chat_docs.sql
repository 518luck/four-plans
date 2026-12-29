CREATE TABLE ai_chat_docs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  data TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE INDEX chat_docs_by_session ON ai_chat_docs(session_id, updated_at);

-- Snapshots reference stable image URLs, including after a version restore.
CREATE TABLE ai_chat_doc_images (
  doc_id TEXT NOT NULL REFERENCES ai_chat_docs(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (doc_id, path)
);

CREATE TABLE ai_chat_doc_versions (
  id TEXT NOT NULL REFERENCES ai_chat_docs(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id, revision)
);

-- Record only successful saves. Keep the most recent 20 prior revisions.
CREATE TRIGGER chat_doc_version AFTER UPDATE OF revision ON ai_chat_docs
BEGIN
  INSERT INTO ai_chat_doc_versions(id, revision, title, data, updated_at)
    VALUES (OLD.id, OLD.revision, OLD.title, OLD.data, OLD.updated_at);
  DELETE FROM ai_chat_doc_versions WHERE id = OLD.id AND revision <= OLD.revision - 20;
END;
