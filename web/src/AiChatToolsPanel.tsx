import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  CalendarCheck,
  CigaretteOff,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type { AiChatToolMode } from "../../shared/contracts";
import { ApiError, listChatTools, setChatToolMode } from "./api";
import { useChatCatalog } from "./useChatCatalog";

const modes = [
  { value: "context", label: "每次附上" },
  { value: "on_demand", label: "按需调用" },
  { value: "off", label: "关闭" },
] as const;
const toolIcons: Record<string, LucideIcon> = {
  read_plans: CalendarCheck,
  read_quit_summary: CigaretteOff,
};

export default function AiChatToolsPanel({
  visible,
  onUnauthorized,
}: {
  visible: boolean;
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
        <div>
          <h2 id={headingId}>内置工具</h2>
          <p>普通聊天和多云共用这些设置。修改会自动保存，下一条消息生效。</p>
        </div>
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
      {tools && (
        <>
          <ul className="ai-chat-catalog" aria-label="内置工具列表">
            {tools.map(({ name, label, description, mode }) => {
              const Icon = toolIcons[name] ?? Wrench;
              return (
                <li key={name} className="ai-chat-catalog-row ai-chat-tool-row">
                  <span className="ai-chat-catalog-icon">
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>
                      {label} <code>{name}</code>
                    </h3>
                    <p>{description}</p>
                  </div>
                  <ToggleGroup
                    aria-label={label}
                    className="ai-chat-tool-modes"
                    size="sm"
                    spacing={0}
                    value={[mode]}
                    disabled={saving}
                    onValueChange={([value]) => {
                      const next = modes.find((item) => item.value === value);
                      if (next && next.value !== mode)
                        void changeMode(name, next.value);
                    }}
                  >
                    {modes.map((item) => (
                      <ToggleGroupItem
                        key={item.value}
                        value={item.value}
                        type="button"
                      >
                        {item.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </li>
              );
            })}
          </ul>
          <p className="ai-chat-catalog-message ai-chat-tool-hint">
            选择「按需调用」后，模型需要时才会读取记录。在普通聊天中关闭「结合我的计划与戒烟情况」可同时停用这些工具。
          </p>
        </>
      )}
    </section>
  );
}
