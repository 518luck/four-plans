import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bot, Check, LoaderCircle, Sparkles } from "lucide-react";
import {
  ApiError,
  getAdviceSettings,
  saveAdviceSettings,
  testAdviceSettings,
  type QuitAdviceProtocol,
  type QuitAdviceSettings,
} from "./api";
import { LiquidToggle } from "./interactions";
import {
  findLlmProvider,
  LLM_PROVIDERS,
  type LlmProvider,
} from "./llmProviders";

const DEFAULT_PROVIDER = LLM_PROVIDERS[0];

export default function AiAdviceSettingsPanel({
  onNotify,
  onUnauthorized,
  onChanged,
}: {
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
  onChanged?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [providerSearch, setProviderSearch] = useState("");
  const [protocol, setProtocol] = useState(DEFAULT_PROVIDER.protocol);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_PROVIDER.baseUrl);
  const [model, setModel] = useState(DEFAULT_PROVIDER.defaultModel);
  const [apiKey, setApiKey] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyMasked, setApiKeyMasked] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);
  const baseUrlInput = useRef<HTMLInputElement>(null);
  const selectedProvider = findLlmProvider(baseUrl, protocol);
  const query = providerSearch.trim().toLowerCase();
  const visibleProviders = LLM_PROVIDERS.filter(
    ({ id, name }) => id.includes(query) || name.toLowerCase().includes(query),
  );
  const connection = { protocol, baseUrl: baseUrl.trim(), model: model.trim() };
  const enteredKey = apiKey.trim();
  const canConnect = Boolean(
    connection.baseUrl && connection.model && (enteredKey || hasApiKey),
  );

  function applySettings(s: QuitAdviceSettings) {
    setEnabled(s.enabled);
    setProtocol(s.protocol);
    if (s.baseUrl) setBaseUrl(s.baseUrl);
    if (s.model) setModel(s.model);
    setHasApiKey(s.hasApiKey);
    setApiKeyMasked(s.apiKeyMasked || "");
  }

  function selectProvider(provider: LlmProvider) {
    setProtocol(provider.protocol);
    setBaseUrl(provider.baseUrl);
    setModel(provider.defaultModel);
    setTestResult(null);
  }

  function selectCustomProvider() {
    if (selectedProvider) {
      setBaseUrl("");
      setModel("");
      setTestResult(null);
    }
    baseUrlInput.current?.focus();
  }

  useEffect(() => {
    let active = true;
    void getAdviceSettings()
      .then((s) => {
        if (active) applySettings(s);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized();
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (enabled && !canConnect) {
      onNotify("开启 AI 劝告需填写接口地址、模型名称和 API Key", true);
      return;
    }
    setSaving(true);
    try {
      const saved = await saveAdviceSettings({
        enabled,
        ...connection,
        ...(enteredKey ? { apiKey: enteredKey } : {}),
      });
      applySettings(saved);
      setApiKey("");
      onChanged?.();
      onNotify("AI 戒烟劝告配置已保存");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      onNotify(err instanceof Error ? err.message : "保存失败", true);
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    setSaving(true);
    try {
      const saved = await saveAdviceSettings({
        enabled: false,
        ...connection,
        clearApiKey: true,
      });
      applySettings(saved);
      setApiKey("");
      setTestResult(null);
      onChanged?.();
      onNotify("已清空保存的 API Key");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "操作失败", true);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (!canConnect) {
      onNotify("请先填写接口地址、模型名称和 API Key", true);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAdviceSettings({
        ...connection,
        ...(enteredKey ? { apiKey: enteredKey } : {}),
      });
      setTestResult({
        ok: true,
        msg: `连接成功！示例输出：${res.advice.text}`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : "连接测试失败",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="reminder-settings-section">
      <div className="settings-section-title">
        <Bot size={15} />
        <span>AI 动态戒烟劝告</span>
      </div>
      <div className="settings-row">
        <span>
          启用大模型实时生成劝告
          <small>
            结合你的戒烟天数、省钱数和诱发场景生成；未启用时使用精选库
          </small>
        </span>
        <LiquidToggle
          checked={enabled}
          disabled={loading}
          onChange={setEnabled}
          ariaLabel="启用大模型实时生成劝告"
        />
      </div>
      <form className="settings-field-group" onSubmit={handleSave}>
        {enabled && (
          <>
            <div className="llm-provider-picker">
              <div className="llm-provider-toolbar">
                <label>
                  模型供应商
                  <input
                    type="search"
                    placeholder="搜索名称或 ID"
                    value={providerSearch}
                    onChange={(e) => setProviderSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.preventDefault();
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="llm-provider-option"
                  aria-pressed={!selectedProvider}
                  onClick={selectCustomProvider}
                >
                  自定义接口
                </button>
              </div>
              <div
                className="llm-provider-grid"
                role="group"
                aria-label="供应商预设"
              >
                {visibleProviders.map((provider) => (
                  <button
                    key={provider.id}
                    type="button"
                    className="llm-provider-option"
                    aria-pressed={selectedProvider?.id === provider.id}
                    onClick={() => selectProvider(provider)}
                  >
                    <strong>{provider.name}</strong>
                    <small>{provider.hint}</small>
                  </button>
                ))}
              </div>
              {!visibleProviders.length && (
                <p className="llm-provider-empty" role="status">
                  没有匹配的供应商
                </p>
              )}
            </div>
            <label>
              接口协议
              <select
                value={protocol}
                onChange={(e) => {
                  setProtocol(e.target.value as QuitAdviceProtocol);
                  setTestResult(null);
                }}
              >
                <option value="openai">OpenAI 兼容</option>
                <option value="anthropic">Anthropic 原生</option>
              </select>
            </label>
            <label>
              模型 API 地址
              <input
                ref={baseUrlInput}
                type="url"
                placeholder="https://"
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setTestResult(null);
                }}
                required={enabled}
              />
            </label>
            <div className="llm-model-field">
              <label>
                模型名称
                <input
                  type="text"
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    setTestResult(null);
                  }}
                  required={enabled}
                />
              </label>
              {selectedProvider && (
                <div
                  className="llm-model-options"
                  role="group"
                  aria-label="推荐模型"
                >
                  {selectedProvider.models.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className="llm-model-option"
                      aria-pressed={model === name}
                      onClick={() => {
                        setModel(name);
                        setTestResult(null);
                      }}
                    >
                      {name}
                      {selectedProvider.legacyModels?.includes(name) && (
                        <small>旧型号</small>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label>
              API Key{" "}
              {hasApiKey && (
                <span className="optional">已存 {apiKeyMasked}</span>
              )}
              <input
                type="password"
                autoComplete="off"
                placeholder={
                  hasApiKey ? "留空保持当前密钥，输入新 Key 可覆盖" : "sk-..."
                }
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestResult(null);
                }}
              />
            </label>
          </>
        )}
        <div className="settings-reminder-actions">
          {enabled && (
            <button
              type="button"
              className="button secondary"
              disabled={testing || saving}
              onClick={() => void handleTest()}
            >
              {testing ? (
                <LoaderCircle className="spin" size={13} />
              ) : (
                <Sparkles size={13} />
              )}
              测试生成
            </button>
          )}
          {hasApiKey && (
            <button
              type="button"
              className="button secondary"
              disabled={saving || testing}
              onClick={() => void handleClearKey()}
            >
              清空 Key
            </button>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={saving || testing || loading}
          >
            {saving ? (
              <LoaderCircle className="spin" size={13} />
            ) : (
              <Check size={13} />
            )}
            保存设置
          </button>
        </div>
        {enabled && testResult && (
          <div
            className={`reminder-test-status ${testResult.ok ? "success" : "error"}`}
          >
            {testResult.msg}
          </div>
        )}
      </form>
    </div>
  );
}
