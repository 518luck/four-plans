-- 文件预览不再保留历史版本。先让版本对象进入回收队列，再删除版本表，
-- 避免直接删表留下 R2 孤儿对象；表内的旧内联数据随表一起删除。
INSERT OR IGNORE INTO chat_file_gc(object_key, due)
SELECT object_key, 0 FROM ai_chat_artifact_versions WHERE object_key IS NOT NULL;

DROP TRIGGER chat_artifact_version;
DROP TABLE ai_chat_artifact_versions;

-- 当前文件改为覆盖保存：旧对象不再移交版本表，直接进入回收队列。
CREATE TRIGGER artifacts_update_release
AFTER UPDATE OF object_key ON ai_chat_artifacts
WHEN OLD.object_key IS NOT NULL AND OLD.object_key IS NOT NEW.object_key
BEGIN
  INSERT OR IGNORE INTO chat_file_gc VALUES (OLD.object_key, 0);
END;
