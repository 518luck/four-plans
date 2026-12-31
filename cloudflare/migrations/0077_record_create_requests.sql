-- 历史记录和通过固定开支规则确认的明细没有创建请求编号。
ALTER TABLE savings_entries ADD COLUMN create_request_id TEXT;
CREATE UNIQUE INDEX savings_entries_create_request_id ON savings_entries(create_request_id);

ALTER TABLE health_records ADD COLUMN create_request_id TEXT;
CREATE UNIQUE INDEX health_records_create_request_id ON health_records(create_request_id);
