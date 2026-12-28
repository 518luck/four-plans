import { useRef } from "react";
import type {
  PerceptionScope,
  PerceptionScopes,
} from "../../shared/perception";
import { Button } from "@/components/ui/button";
import { ApiError, jsonBody, request } from "./api";
import {
  useChatCatalog,
  type McpCatalog,
  type SkillCatalog,
  type useToolCatalog,
} from "./useChatCatalog";
import { perceptionCatalog } from "./perceptionCatalog";
import PerceptionOverview from "./PerceptionOverview";
import type { PerceptionCapabilities } from "./PerceptionScopeItems";
import PageLoading from "./PageLoading";
import PerceptionEditor from "./PerceptionEditor";
import type { ActiveChatModel } from "./aiChatModels";
import type { ReminderExtensionState } from "./FeishuReminderExtension";
import type { MascotSettingsState } from "./useMascotSettings";
import "./perception.css";

const endpoint = "/api/assistant/perception";
type Preferences = { scopes: PerceptionScopes };
function loadPreferences(signal: AbortSignal) {
  return request<Preferences>(endpoint, { signal });
}

export default function MascotContextPanel({
  visible,
  editing,
  detailQuery,
  onEdit,
  mcpCatalog,
  catalog,
  skillCatalog,
  search,
  activeModel,
  config,
  reminders,
  onOpenDefaults,
  onOpenDiary,
  onUnauthorized,
}: {
  visible: boolean;
  editing: PerceptionScope | null;
  detailQuery: string;
  onEdit: (scope: PerceptionScope | null) => void;
  mcpCatalog: McpCatalog;
  catalog: ReturnType<typeof useToolCatalog>;
  skillCatalog: SkillCatalog;
  search: string;
  activeModel: ActiveChatModel;
  config: MascotSettingsState;
  reminders: ReminderExtensionState;
  onOpenDefaults: () => void;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
}) {
  const preferences = useChatCatalog(visible, loadPreferences, onUnauthorized);
  const returnButton = useRef<HTMLButtonElement | null>(null);
  if (!visible && !editing) return null;

  function closeEditor() {
    onEdit(null);
    requestAnimationFrame(() => returnButton.current?.focus());
  }

  const { items, setItems } = preferences;
  const failed = [preferences, catalog, skillCatalog, mcpCatalog].find(
    (entry) => entry.loadError,
  );
  const options =
    items && catalog.items && skillCatalog.items && mcpCatalog.items
      ? perceptionCatalog(skillCatalog.items, catalog.items, mcpCatalog.items)
      : null;
  const capabilities: PerceptionCapabilities = {
    skillCatalog,
    catalog,
    mcpCatalog,
    config,
    reminders,
    activeModel,
    onOpenDefaults,
    onOpenDiary,
    onUnauthorized,
  };
  async function save(scope: PerceptionScope, selected: string[]) {
    try {
      const saved = await request<Preferences>(endpoint, {
        method: "PUT",
        body: jsonBody({ scope, items: selected }),
      });
      setItems(saved);
      closeEditor();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      throw error;
    }
  }
  return (
    <>
      <section
        hidden={!!editing}
        className="perception-panel"
        aria-labelledby="context-heading"
      >
        <header className="ai-chat-catalog-heading">
          <h1 id="context-heading">感知范围</h1>
        </header>
        {mcpCatalog.saveError && (
          <p role="alert" className="ai-chat-catalog-error">
            {mcpCatalog.saveError}
          </p>
        )}
        {failed ? (
          <p role="alert" className="ai-chat-catalog-error">
            {failed.loadError}{" "}
            <Button variant="outline" size="sm" onClick={failed.retry}>
              重试
            </Button>
          </p>
        ) : !items || !options ? (
          <PageLoading>正在读取感知配置…</PageLoading>
        ) : (
          <PerceptionOverview
            search={search}
            scopes={items.scopes}
            options={options}
            capabilities={capabilities}
            onEdit={(scope, button) => {
              returnButton.current = button;
              onEdit(scope);
            }}
          />
        )}
      </section>
      {editing && items && options && (
        <PerceptionEditor
          key={editing}
          scope={editing}
          scopes={items.scopes}
          options={options}
          query={detailQuery}
          onSave={save}
          onClose={closeEditor}
        />
      )}
    </>
  );
}
