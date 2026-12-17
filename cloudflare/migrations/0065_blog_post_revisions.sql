CREATE TABLE blog_post_revisions (
  post_id INTEGER NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  snapshot INTEGER NOT NULL CHECK (snapshot IN (0, 1)),
  payload TEXT NOT NULL,
  PRIMARY KEY (post_id, version)
) WITHOUT ROWID;

-- Keep the existing conflict token and timestamp when starting history.
INSERT INTO blog_post_revisions (post_id, version, updated_at, snapshot, payload)
SELECT id, version, updated_at, 1, json_array(title, content) FROM blog_posts;

CREATE TRIGGER blog_post_first_revision AFTER INSERT ON blog_posts
BEGIN
  INSERT INTO blog_post_revisions (post_id, version, updated_at, snapshot, payload)
  VALUES (NEW.id, NEW.version, NEW.updated_at, 1, json_array(NEW.title, NEW.content));
END;
