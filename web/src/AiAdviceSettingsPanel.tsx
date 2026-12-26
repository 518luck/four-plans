import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  ApiError,
  saveAdviceSettings,
  testAdviceSettings,
  type LlmProviderConfig,
  type QuitAdviceSettings,
} from "./api";
import { useChatModels, type ChatModelBinding } from "./aiChatModels";

export default function AiAdviceSettingsPanel({
  providers,
  defaultModel,
  settings,
  disabled,
  onNotify,
  onUnauthorized,
  onSaving,
  onSaved,
}: {
  providers: LlmProviderConfig[];
  defaultModel: ChatModelBinding | null;
  settings: QuitAdviceSettings;
  disabled: boolean;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
  onSaving: (saving: boolean) => void;
  onSaved: (settings: QuitAdviceSettings) => void;
}) {
  const [pending, setPending] = useState<"save" | "test" | null>(null);
  const [preview, setPreview] = useState("");
  const { enabled, providerId, model } = settings;
  const { selected, providerName, selectedLabel } = useChatModels(
    providers,
    defaultModel,
    providerId
      ? {
          providerId,
          model:
            model ||
            providers.find(({ id }) => id === providerId)?.defaultModel,
        }
      : null,
  );

  useEffect(() => {
    setPreview("");
  }, [selected?.providerId, selected?.model]);

  async function run(action: "save" | "test") {
    if (disabled || (!selected && (action === "test" || !enabled))) return;
    setPending(action);
    onSaving(true);
    setPreview("");
    try {
      if (action === "save") {
        onSaved(
          await saveAdviceSettings({ enabled: !enabled, providerId, model }),
        );
        onNotify(enabled ? "已关闭 AI 戒烟劝告" : "已开启 AI 戒烟劝告");
      } else if (selected) {
        const { advice } = await testAdviceSettings(selected);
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
      onSaving(false);
    }
  }

  return (
    <>
      <div className="model-switch-row">
        <Label>
          AI 戒烟劝告
          <Switch
            checked={enabled}
            disabled={disabled || (!enabled && !selected)}
            onCheckedChange={() => void run("save")}
            aria-label="启用 AI 戒烟劝告"
          />
        </Label>
        <p>
          开启后，戒烟页可见时每 5
          分钟更新清醒提醒。生成和测试会发送戒烟统计，救急时还会发送诱因和近期建议。
        </p>
        {selected && (
          <div className="ms-auto flex min-w-0 items-center gap-3">
            <span
              className="truncate text-xs text-muted-foreground"
              title={selected.model}
            >
              测试使用 {providerName} · {selectedLabel}
            </span>
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={disabled}
              onClick={() => void run("test")}
            >
              {pending === "test" ? "生成中…" : "测试生成"}
            </Button>
          </div>
        )}
      </div>
      {!selected && (
        <p className="llm-hint" role="status">
          请在上方为戒烟劝告应用可用的文本模型。
        </p>
      )}
      {preview && (
        <p className="reminder-test-status success" role="status">
          {preview}
        </p>
      )}
    </>
  );
}
