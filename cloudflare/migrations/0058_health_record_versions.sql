-- 0057 重建表后可能重用已删除的尾部 ID。旧自增上限已丢失，
-- 将现有记录的版本移到毫秒时间戳范围，阻止旧窗口误改或误删同号记录。
UPDATE health_records SET version = unixepoch() * 1000 + version;
