CREATE TABLE health_articles (
  id INTEGER PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  published_on TEXT NOT NULL,
  category TEXT NOT NULL,
  content_json TEXT
);
CREATE INDEX health_articles_category_date ON health_articles(category, published_on DESC, id DESC);
CREATE INDEX health_articles_date ON health_articles(published_on DESC, id DESC);

-- 旧快照也进入书库，首次同步时按与新文章相同的规则分类。
INSERT INTO health_articles(url, title, published_on, category)
SELECT json_extract(value, '$.url'), json_extract(value, '$.title'), json_extract(value, '$.date'), ''
FROM health_news, json_each(items_json);
DROP TABLE health_news;

CREATE TABLE health_news_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at TEXT NOT NULL
);
