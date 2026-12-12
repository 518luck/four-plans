import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  CalendarCheck,
  CigaretteOff,
  Info,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type { AiChatToolMode } from "../../shared/contracts";
import { ApiError, listChatTools, setChatToolMode } from "./api";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { useChatCatalog } from "./useChatCatalog";

const toolIcons: Record<string, LucideIcon> = {
  read_plans: CalendarCheck,
  read_quit_summary: CigaretteOff,
};

export default function AiChatToolsPanel({
  visible,
  search,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  onUnauthorized: () => void;
}) {
  const headingId = useId();
  const {
    items: tools,
    setItems,
    loadError,
    retry,
  } = useChatCatalog(visible, listChatTools, onUnauthorized);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const matches = tools?.filter(({ name, label, description }) =>
    matchesCatalog(search, name, label, description),
  );

  async function changeMode(name: string, mode: AiChatToolMode) {
    setSaving(true);
    setError("");
    try {
      setItems(await setChatToolMode(name, mode));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>内置工具</h1>
        <p>助手只会按需调用已开启的工具，读取对应的计划或戒烟记录。</p>
        {saving && (
          <span role="status" className="ai-chat-catalog-message">
            正在保存…
          </span>
        )}
      </header>
      {(loadError || error) && (
        <Alert variant="destructive">
          <AlertDescription>
            {loadError || error}
            {loadError && (
              <Button type="button" variant="outline" size="sm" onClick={retry}>
                重试
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!tools && !loadError && (
        <p className="ai-chat-catalog-message" role="status">
          正在加载工具…
        </p>
      )}
      {matches?.length ? (
        <>
          <ul className="ai-chat-catalog" aria-label="内置工具列表">
            {matches.map(({ name, label, description, mode }) => {
              const Icon = toolIcons[name] ?? Wrench;
              return (
                <ChatCatalogCard
                  key={name}
                  icon={<Icon size={19} aria-hidden="true" />}
                  title={
                    <>
                      <h2>{label}</h2>
                      <code>{name}</code>
                    </>
                  }
                  toggle={
                    <Switch
                      aria-label={label}
                      aria-describedby={`${headingId}-${name}`}
                      checked={mode === "on_demand"}
                      disabled={saving}
                      onCheckedChange={(checked) =>
                        void changeMode(name, checked ? "on_demand" : "off")
                      }
                    />
                  }
                >
                  <p id={`${headingId}-${name}`}>{description}</p>
                </ChatCatalogCard>
              );
            })}
          </ul>
          <p className="ai-chat-catalog-note">
            <Info size={15} aria-hidden="true" />
            普通聊天和多云共用这些设置。修改会自动保存，从下一条消息起生效。
          </p>
        </>
      ) : (
        matches && <ChatCatalogNoResults />
      )}
    </section>
  );
}
