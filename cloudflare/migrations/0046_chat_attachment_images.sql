ALTER TABLE ai_chat_attachments ADD COLUMN pages INTEGER NOT NULL DEFAULT 0;
CREATE TABLE ai_chat_attachment_images (
  path TEXT NOT NULL REFERENCES ai_chat_attachments(path) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (path, page)
);
