-- Only the root of an article branch has a folder. Children follow their parent.
ALTER TABLE blog_posts ADD COLUMN parent_id INTEGER
  REFERENCES blog_posts(id) ON DELETE CASCADE
  CHECK (parent_id IS NULL OR folder_id IS NULL);

CREATE INDEX blog_posts_parent ON blog_posts(parent_id);
