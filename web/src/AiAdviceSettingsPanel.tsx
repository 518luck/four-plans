import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  getAdviceSettings,
  saveAdviceSettings,
  testAdviceSettings,
  type LlmProviderConfig,
  type QuitAdviceSettings,
} from "./api";
import { getChatModels, type ChatModelBinding } from "./aiChatModels";
import ModelSelectField from "./ModelSelectField";
import { isTextProvider } from "./llmProviders";

export default function AiAdviceSettingsPanel({
  providers,
  defaultModel,
  onOpenProviders,
  onNotify,
  onUnauthorized,
  onChanged,
}: {
  providers: LlmProviderConfig[] | null;
  defaultModel: ChatModelBinding | null;
  onOpenProviders: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
  onChanged: () => void;
}) {
  const [settings, setSettings] = useState<QuitAdviceSettings | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState<"save" | "test" | null>(null);
  const [preview, setPreview] = useState("");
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

  const available = providers?.filter(isTextProvider) ?? [];
  const binding = settings.providerId
    ? {
        providerId: settings.providerId,
        model:
          settings.model ||
          available.find(({ id }) => id === settings.providerId)
            ?.defaultModel ||
          "",
      }
    : undefined;
  const { groups, selected } = getChatModels(
    available,
    defaultModel,
    binding ?? null,
  );
  const canGenerate = Boolean(settings.enabled && selected);

  function edit(next: QuitAdviceSettings) {
    setSettings(next);
    setPreview("");
  }

  async function run(action: "save" | "test") {
    if (!settings || (settings.enabled && !canGenerate)) return;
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
          启用 AI 戒烟劝告
          <small>
            开启并保存后，「清醒提醒」会在进入戒烟追踪时向所选模型发送戒烟统计，页面可见时每
            5 分钟更新一次。「帮我缓一缓」会发送诱因和近期建议。
          </small>
        </span>
        <Switch
          checked={settings.enabled}
          disabled={Boolean(pending)}
          onCheckedChange={(enabled) => edit({ ...settings, enabled })}
          aria-label="启用 AI 戒烟劝告"
        />
      </div>
      <fieldset
        className="llm-advice-fields grid gap-2"
        disabled={Boolean(pending)}
      >
        {settings.enabled &&
          (providers === null ? (
            <p className="llm-hint" role="status">
              正在读取模型供应商…
            </p>
          ) : groups.length === 0 ? (
            <div className="settings-reminder-fallback">
              <p>请先添加带 API Key 和可用文本模型的供应商。</p>
              <Button variant="outline" type="button" onClick={onOpenProviders}>
                去配置模型供应商
              </Button>
            </div>
          ) : (
            <>
              <ModelSelectField
                label="戒烟模型"
                providers={available}
                value={binding}
                onChange={(next) =>
                  edit({
                    enabled: settings.enabled,
                    providerId: next?.providerId ?? "",
                    model: next?.model ?? "",
                  })
                }
                inheritLabel="跟随默认模型"
                disabled={Boolean(pending)}
              />
              <p className="llm-hint" role="status">
                {canGenerate
                  ? "点击「测试生成」会将当前戒烟统计发送给所选模型。"
                  : binding
                    ? "原模型不可用，请重新选择。"
                    : "请先保存默认模型，或单独选择戒烟模型。"}
              </p>
            </>
          ))}
        <div className="settings-reminder-actions">
          {settings.enabled && (
            <Button
              variant="outline"
              type="button"
              disabled={!canGenerate}
              onClick={() => void run("test")}
            >
              {pending === "test" ? "生成中…" : "测试生成"}
            </Button>
          )}
          <Button type="submit" disabled={settings.enabled && !canGenerate}>
            {pending === "save" ? "保存中…" : "保存设置"}
          </Button>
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
