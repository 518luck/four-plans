import { useState } from "react";
import {
  ChevronRight,
  Sparkles,
  Wrench,
  Plug,
  Puzzle,
  Clock3,
  type LucideIcon,
  Globe2,
  LayoutGrid,
  MessagesSquare,
  PanelsTopLeft,
  Bot,
  BookOpen,
  Activity,
  MapPin,
  Settings,
  Wallet,
  CalendarCheck,
  ChartColumn,
  Tag,
  Pencil,
} from "lucide-react";
import { productPages, type ProductPage } from "../../shared/productContext";
import type {
  PerceptionScope,
  PerceptionScopes,
} from "../../shared/perception";
import type { McpConfig } from "../../shared/mcpConfig.mts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, jsonBody, request } from "./api";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import {
  useChatCatalog,
  type SkillCatalog,
  type useToolCatalog,
} from "./useChatCatalog";
import {
  matchesPerception,
  perceptionCatalog,
  type PerceptionOption,
} from "./perceptionCatalog";
import PerceptionEditor from "./PerceptionEditor";
import "./perception.css";

const endpoint = "/api/assistant/perception";
type Preferences = { scopes: PerceptionScopes };
async function loadPreferences(signal: AbortSignal) {
  const [preferences, mcp] = await Promise.all([
    request<Preferences>(endpoint, { signal }),
    request<McpConfig>("/api/settings/mcp", { signal }),
  ]);
  return { ...preferences, mcp };
}

const icons: Partial<Record<ProductPage, LucideIcon>> = {
  board: LayoutGrid,
  chat: MessagesSquare,
  mascot: Bot,
  diary: BookOpen,
  health: Activity,
  "life-map": MapPin,
  settings: Settings,
  savings: Wallet,
  recurring: CalendarCheck,
  statistics: ChartColumn,
  tags: Tag,
};
const featured: ProductPage[] = ["board", "chat", "mascot"];
const pages = [
  ...featured,
  ...(Object.keys(productPages) as ProductPage[]).filter(
    (id) => !featured.includes(id),
  ),
];

const itemIcons: Record<string, LucideIcon> = {
  builtin: Sparkles,
  skill: Sparkles,
  tool: Wrench,
  mcp: Plug,
  extension: Puzzle,
  context: Clock3,
};

function ScopeTags({
  ids,
  options,
}: {
  ids: string[];
  options: Map<string, PerceptionOption>;
}) {
  return (
    <span className="perception-tags">
      {ids.map((id) => {
        const [type, name] = id.split(":");
        const Icon = itemIcons[type];
        const item = options.get(id);
        return (
          <Badge
            key={id}
            variant="outline"
            title={item?.group}
            className="h-auto max-w-full gap-1.5 rounded-md py-1 text-left font-normal whitespace-normal wrap-anywhere"
          >
            <Icon aria-hidden="true" />
            {item?.title ?? `已移除 · ${name}`}
            {item?.disabled && " · 已停用"}
          </Badge>
        );
      })}
    </span>
  );
}

export function PerceptionOverview({
  search,
  scopes,
  options,
  onEdit,
}: {
  search: string;
  scopes: PerceptionScopes;
  options: PerceptionOption[];
  onEdit: (scope: PerceptionScope) => void;
}) {
  const byId = new Map(options.map((o) => [o.id, o]));
  const global = scopes.global ?? [];
  const query = matchesCatalog(search, "感知范围") ? "" : search;
  function matchesItems(ids: string[]) {
    return ids.some((id) => {
      const item = byId.get(id);
      return item ? matchesPerception(query, item) : matchesCatalog(query, id);
    });
  }
  const showGlobal =
    matchesCatalog(query, "全局感知", "全局配置", "Global", "共用") ||
    matchesItems(global);
  const localItems = (page: ProductPage) =>
    (scopes[page] ?? []).filter((id) => !global.includes(id));
  const matches = pages.filter(
    (page) =>
      matchesCatalog(query, productPages[page], page, "页面感知") ||
      matchesItems(localItems(page)),
  );
  if (!showGlobal && !matches.length) return <ChatCatalogNoResults />;
  return (
    <>
      {showGlobal && (
        <ul className="ai-chat-catalog" aria-label="全局感知设置">
          <ChatCatalogCard
            icon={<Globe2 size={20} aria-hidden="true" />}
            title={<h2>全局感知</h2>}
            kind="Global"
            toggle={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onEdit("global")}
              >
                <Pencil aria-hidden="true" data-icon="inline-start" />
                配置共用项
              </Button>
            }
          >
            <div className="perception-shared grid gap-2">
              <p>所有页面共用，保存后同步更新。</p>
              {global.length ? (
                <ScopeTags ids={global} options={byId} />
              ) : (
                <p>尚未关联共用项</p>
              )}
            </div>
          </ChatCatalogCard>
        </ul>
      )}
      {matches.length > 0 && (
        <section className="mt-5 grid gap-3" aria-label="页面感知">
          <div className="flex items-baseline gap-2">
            <h2 className="text-base font-semibold">页面感知</h2>
            <span className="text-xs text-muted-foreground">
              {matches.length} 个页面
            </span>
          </div>
          <ul className="ai-chat-catalog is-grid" aria-label="页面感知配置">
            {matches.map((page) => {
              const Icon = icons[page] ?? PanelsTopLeft;
              const local = localItems(page);
              const name = productPages[page];
              return (
                <li key={page}>
                  <button
                    type="button"
                    className="perception-page"
                    aria-label={`配置${name}`}
                    aria-haspopup="dialog"
                    onClick={() => onEdit(page)}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="ai-chat-catalog-icon">
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 text-[15px] font-semibold wrap-anywhere">
                        {name}
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </span>
                    {local.length ? (
                      <ScopeTags ids={local} options={byId} />
                    ) : (
                      <span className="text-[13px] text-muted-foreground">
                        沿用全局感知
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

export default function MascotContextPanel({
  catalog,
  skillCatalog,
  search,
  onUnauthorized,
}: {
  catalog: ReturnType<typeof useToolCatalog>;
  skillCatalog: SkillCatalog;
  search: string;
  onUnauthorized: () => void;
}) {
  const preferences = useChatCatalog(true, loadPreferences, onUnauthorized);
  const [editing, setEditing] = useState<PerceptionScope | null>(null);
  const { items, setItems } = preferences;
  const failed = [preferences, catalog, skillCatalog].find(
    (entry) => entry.loadError,
  );
  const options =
    items && catalog.items && skillCatalog.items
      ? perceptionCatalog(skillCatalog.items, catalog.items, items.mcp)
      : null;
  async function save(scope: PerceptionScope, selected: string[]) {
    try {
      const { scopes } = await request<Preferences>(endpoint, {
        method: "PUT",
        body: jsonBody({ scope, items: selected }),
      });
      setItems((current) => current && { ...current, scopes });
      setEditing(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      throw error;
    }
  }
  return (
    <section aria-labelledby="context-heading">
      <header className="ai-chat-catalog-heading">
        <h1 id="context-heading">感知范围</h1>
        <p>
          在这里整理各个页面关联的能力。选择仅用于展示，已启用的技能在任何页面都能调用。
        </p>
      </header>
      {failed ? (
        <p role="alert" className="ai-chat-catalog-error">
          {failed.loadError}{" "}
          <Button variant="outline" size="sm" onClick={failed.retry}>
            重试
          </Button>
        </p>
      ) : !items || !options ? (
        <p className="ai-chat-catalog-message" role="status">
          正在读取感知配置…
        </p>
      ) : (
        <>
          <PerceptionOverview
            search={search}
            scopes={items.scopes}
            options={options}
            onEdit={setEditing}
          />
          {editing && (
            <PerceptionEditor
              scope={editing}
              scopes={items.scopes}
              options={options}
              onSave={save}
              onClose={() => setEditing(null)}
            />
          )}
        </>
      )}
    </section>
  );
}
