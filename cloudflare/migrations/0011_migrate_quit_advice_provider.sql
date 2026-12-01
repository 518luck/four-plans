WITH legacy AS (
  SELECT
    MAX(CASE WHEN key = 'quit_ai_enabled' THEN value END) AS enabled,
    MAX(CASE WHEN key = 'quit_ai_protocol' THEN value END) AS protocol,
    COALESCE(MAX(CASE WHEN key = 'quit_ai_base_url' THEN value END), '') AS base_url,
    COALESCE(MAX(CASE WHEN key = 'quit_ai_model' THEN value END), '') AS model,
    COALESCE(MAX(CASE WHEN key = 'quit_ai_api_key' THEN value END), '') AS api_key
  FROM settings
  WHERE key IN ('quit_ai_enabled', 'quit_ai_protocol', 'quit_ai_base_url', 'quit_ai_model', 'quit_ai_api_key')
  HAVING COUNT(*) > 0
),
-- Both rows must refer to the same generated provider ID.
connection AS MATERIALIZED (
  SELECT legacy.*,
    CASE WHEN base_url <> '' OR model <> '' OR api_key <> ''
      THEN lower(hex(randomblob(16))) ELSE '' END AS provider_id
  FROM legacy
),
migrated(key, value) AS (
  SELECT 'llm_providers', json_array(json_object(
    'id', provider_id,
    'name', '戒烟劝告供应商',
    'protocol', CASE WHEN protocol = 'anthropic' THEN protocol ELSE 'openai' END,
    'baseUrl', base_url,
    'defaultModel', model,
    'models', json(CASE WHEN model = '' THEN '[]' ELSE json_array(json_object('id', model)) END),
    'apiKey', api_key
  ))
  FROM connection WHERE provider_id <> ''
  UNION ALL
  SELECT 'quit_advice_settings', json_object(
    'enabled', json(CASE WHEN enabled = 'true' THEN 'true' ELSE 'false' END),
    'providerId', provider_id,
    'model', model
  )
  FROM connection
)
INSERT INTO settings(key, value, updated_at)
SELECT key, value, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM migrated WHERE true
ON CONFLICT(key) DO UPDATE SET
  value = json_insert(settings.value, '$[#]', json_extract(excluded.value, '$[0]')),
  updated_at = excluded.updated_at
WHERE settings.key = 'llm_providers';

DELETE FROM settings
WHERE key IN ('quit_ai_enabled', 'quit_ai_protocol', 'quit_ai_base_url', 'quit_ai_model', 'quit_ai_api_key');
