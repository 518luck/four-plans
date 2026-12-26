import { useId, useState } from "react";
import { ChevronRight, CigaretteOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  ApiError,
  getAdviceSettings,
  saveAdviceSettings,
  testAdviceSettings,
} from "./api";
import { adviceModelBinding, useChatModels } from "./aiChatModels";
import { ChatCatalogCard } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import { useChatCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

const title = "AI 戒烟劝告";
const description =
  "戒烟页可见时，每 5 分钟更新清醒提醒。生成和测试会向模型发送戒烟统计，救急时还会发送诱因、补充说明和近期建议。";
export const adviceExtension = { title, description };

export function matchesAdviceExtension(search: string) {
  return matchesCatalog(
    search,
    title,
    description,
    "帮我缓一缓",
    "换个方法",
    "测试生成",
  );
}

export default function QuitAdviceExtension({
  config,
  onOpenDefaults,
  onUnauthorized,
}: {
  config: MascotSettingsState;
  onOpenDefaults: () => void;
  onUnauthorized: () => void;
}) {
  const descriptionId = useId();
  const {
    items: advice,
    setItems: setAdvice,
    loadError,
    retry,
  } = useChatCatalog(true, getAdviceSettings, onUnauthorized);
  const [pending, setPending] = useState<"save" | "test" | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const { settings, available, providerLoadError, settingsLoadError } = config;
  const loadFailure = loadError || providerLoadError || settingsLoadError;
  const { selected, providerName, selectedLabel } = useChatModels(
    available,
    settings?.providerId ? settings : null,
    advice ? (adviceModelBinding(available, advice) ?? null) : null,
  );
  const ready = Boolean(advice && settings && config.providers);
  const modelLabel = selected
    ? providerName + " · " + selectedLabel
    : "选择模型";

  async function run(action: "save" | "test") {
    if (!advice || pending) return;
    setPending(action);
    setPreview("");
    setError("");
    try {
      if (action === "save") {
        setAdvice(
          await saveAdviceSettings({ ...advice, enabled: !advice.enabled }),
        );
      } else if (selected) {
        const result = await testAdviceSettings(selected);
        setPreview(result.advice.text);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        setError(cause instanceof Error ? cause.message : "操作失败，请重试");
    } finally {
      setPending(null);
    }
  }

  return (
    <ChatCatalogCard
      icon={<CigaretteOff size={19} aria-hidden="true" />}
      kind="AI"
      title={<h3>{title}</h3>}
      toggle={
        <Switch
          aria-label={"启用 " + title}
          aria-describedby={descriptionId}
          checked={advice?.enabled ?? false}
          disabled={
            !advice || !!pending || (!advice.enabled && (!ready || !selected))
          }
          onCheckedChange={() => void run("save")}
        />
      }
    >
      <div className="flex flex-col gap-2">
        <div
          id={descriptionId}
          className="text-[13px] leading-relaxed text-balance"
        >
          {description}
        </div>
        {loadFailure ? (
          <Alert variant="destructive">
            <AlertDescription>
              {loadFailure}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (loadError) retry();
                  if (providerLoadError || settingsLoadError) config.reload();
                }}
              >
                重新读取
              </Button>
            </AlertDescription>
          </Alert>
        ) : !ready ? (
          <p role="status">正在读取劝告设置…</p>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="xs"
              variant="link"
              className="min-w-0 shrink px-0"
              onClick={onOpenDefaults}
              aria-label={"戒烟劝告模型设置，" + modelLabel}
              title={
                selected
                  ? modelLabel + " · 更换模型"
                  : "前往「模型分配」选择戒烟劝告模型"
              }
            >
              <span className="truncate">{modelLabel}</span>
              <ChevronRight data-icon="inline-end" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!selected || !!pending}
              onClick={() => void run("test")}
            >
              {pending === "test" ? "生成中…" : "测试生成"}
            </Button>
          </div>
        )}
        {preview && (
          <div role="status" className="wrap-anywhere">
            {preview}
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
    </ChatCatalogCard>
  );
}
