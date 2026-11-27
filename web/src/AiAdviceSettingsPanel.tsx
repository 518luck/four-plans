import { useEffect, useState, type FormEvent } from "react";
import { Bot, Check, LoaderCircle, Sparkles } from "lucide-react";
import {
  ApiError,
  getAdviceSettings,
  saveAdviceSettings,
  testAdviceSettings,
  type QuitAdviceSettings,
} from "./api";
import { LiquidToggle } from "./interactions";

const MODEL_PRESETS = [
  {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
  },
  {
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
  {
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
  },
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
];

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
  const [baseUrl, setBaseUrl] = useState("https://api.deepseek.com");
  const [model, setModel] = useState("deepseek-chat");
  const [apiKey, setApiKey] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyMasked, setApiKeyMasked] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  function applySettings(s: QuitAdviceSettings) {
    setEnabled(s.enabled);
    if (s.baseUrl) setBaseUrl(s.baseUrl);
    if (s.model) setModel(s.model);
    setHasApiKey(s.hasApiKey);
    setApiKeyMasked(s.apiKeyMasked || "");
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
    if (enabled && (!baseUrl.trim() || !model.trim() || (!apiKey.trim() && !hasApiKey))) {
      onNotify("开启 AI 劝告需填写接口地址、模型名称和 API Key", true);
      return;
    }
    setSaving(true);
    try {
      const saved = await saveAdviceSettings({
        enabled,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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
        baseUrl: baseUrl.trim(),
        model: model.trim(),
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
    if (!baseUrl.trim() || !model.trim() || (!apiKey.trim() && !hasApiKey)) {
      onNotify("请先填写接口地址、模型名称和 API Key", true);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAdviceSettings({
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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
          <small>结合你的戒烟天数、省钱数和诱发场景生成；未启用时使用精选库</small>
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
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {MODEL_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={`button small secondary`}
                  onClick={() => {
                    setBaseUrl(preset.baseUrl);
                    setModel(preset.model);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <label>
              模型 API 地址（OpenAI 兼容）
              <input
                type="url"
                placeholder="https://api.deepseek.com"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                required={enabled}
              />
            </label>
            <label>
              模型名称 Model
              <input
                type="text"
                placeholder="deepseek-chat"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                required={enabled}
              />
            </label>
            <label>
              API Key{" "}
              {hasApiKey && (
                <span className="optional">已存 {apiKeyMasked}</span>
              )}
              <input
                type="password"
                autoComplete="off"
                placeholder={
                  hasApiKey
                    ? "留空保持当前密钥，输入新 Key 可覆盖"
                    : "sk-..."
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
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
            disabled={saving || loading}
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
