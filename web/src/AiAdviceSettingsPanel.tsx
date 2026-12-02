import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  getAdviceSettings,
  saveAdviceSettings,
  testAdviceSettings,
  type LlmProviderConfig,
  type QuitAdviceSettings,
} from "./api";
import { LiquidToggle } from "./interactions";
import LlmBindingFields from "./LlmBindingFields";
import { isConfiguredProvider } from "./llmProviders";

export default function AiAdviceSettingsPanel({
  providers,
  onOpenProviders,
  onNotify,
  onUnauthorized,
  onChanged,
}: {
  providers: LlmProviderConfig[] | null;
  onOpenProviders: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
  onChanged: () => void;
}) {
  const [settings, setSettings] = useState<QuitAdviceSettings | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState<"save" | "test" | null>(null);
  const [preview, setPreview] = useState("");
  const available = providers?.filter(isConfiguredProvider) ?? [];
  const provider = available.find(({ id }) => id === settings?.providerId);
  const canGenerate = Boolean(
    provider && (settings?.model.trim() || provider.defaultModel),
  );

  useEffect(() => {
    let active = true;
    void getAdviceSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else
          setLoadError(
            error instanceof Error ? error.message : "暂时无法读取劝告设置",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  if (!settings) {
    return (
      <p className="llm-hint" role="status">
        {loadError || "正在读取劝告设置…"}
      </p>
    );
  }

  function edit(next: QuitAdviceSettings) {
    setSettings(next);
    setPreview("");
  }

  async function run(action: "save" | "test") {
    if (!settings) return;
    setPending(action);
    setPreview("");
    try {
      if (action === "save") {
        setSettings(await saveAdviceSettings(settings));
        onChanged();
        onNotify("AI 戒烟劝告设置已保存");
      } else {
        const { advice } = await testAdviceSettings({
          providerId: settings.providerId,
          model: settings.model,
        });
        setPreview(advice.text);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        onNotify(
          error instanceof Error ? error.message : "操作失败，请重试",
          true,
        );
    } finally {
      setPending(null);
    }
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    void run("save");
  }

  return (
    <form onSubmit={handleSave}>
      <div className="settings-row llm-advice-toggle">
        <span>
          启用大模型实时生成劝告
          <small>
            开启后，「帮我缓一缓」会请 AI
            给出当下能做的事。关闭时，日常劝告使用精选内容。
          </small>
        </span>
        <LiquidToggle
          checked={settings.enabled}
          disabled={Boolean(pending)}
          onChange={(enabled) => edit({ ...settings, enabled })}
          ariaLabel="启用大模型实时生成劝告"
        />
      </div>
      <fieldset
        className="settings-field-group llm-advice-fields"
        disabled={Boolean(pending)}
      >
        {settings.enabled &&
          (providers === null ? (
            <p className="llm-hint" role="status">
              请在模型供应商模块读取配置。
            </p>
          ) : available.length === 0 ? (
            <div className="settings-reminder-fallback">
              <p>请先保存一个带 API Key 的模型供应商。</p>
              <button
                type="button"
                className="button secondary"
                onClick={onOpenProviders}
              >
                去配置模型供应商
              </button>
            </div>
          ) : (
            <LlmBindingFields
              providers={available}
              binding={settings}
              onChange={(binding) => edit({ ...settings, ...binding })}
            />
          ))}
        <div className="settings-reminder-actions">
          {settings.enabled && (
            <button
              type="button"
              className="button secondary"
              disabled={!canGenerate}
              onClick={() => void run("test")}
            >
              {pending === "test" ? "生成中…" : "测试生成"}
            </button>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={settings.enabled && !canGenerate}
          >
            {pending === "save" ? "保存中…" : "保存设置"}
          </button>
        </div>
        {canGenerate && preview && (
          <p className="reminder-test-status success" role="status">
            {preview}
          </p>
        )}
      </fieldset>
    </form>
  );
}
