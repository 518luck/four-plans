-- 0060 的文章表仅存放自动抓取的北京市卫健委栏目，用户健康记录独立存储。
DROP TABLE health_articles;
DELETE FROM health_news_sync;

CREATE TABLE health_reviews (
  id INTEGER PRIMARY KEY,
  review_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  published_on TEXT NOT NULL,
  category TEXT NOT NULL,
  content_json TEXT NOT NULL,
  verified_at TEXT NOT NULL
);
CREATE INDEX health_reviews_category_date ON health_reviews(category, published_on DESC, id DESC);
