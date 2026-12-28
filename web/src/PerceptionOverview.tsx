import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  Bot,
  CalendarCheck,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  Clock3,
  Globe2,
  LayoutGrid,
  MapPin,
  MessagesSquare,
  PanelsTopLeft,
  Plug,
  Puzzle,
  Settings,
  Sparkles,
  Tag,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { productPages, type ProductPage } from "../../shared/productContext";
import type {
  PerceptionScope,
  PerceptionScopes,
} from "../../shared/perception";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ChatCatalogKind, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import { matchesPerception, type PerceptionOption } from "./perceptionCatalog";

const icons: Partial<Record<PerceptionScope, LucideIcon>> = {
  global: Globe2,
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
type PageGroup = {
  id: string;
  title: string;
  icon: LucideIcon;
  pages: ProductPage[];
};
const pageGroups: PageGroup[] = [
  {
    id: "plan",
    title: "计划",
    icon: LayoutGrid,
    pages: ["board", "statistics", "recurring", "review", "tags"],
  },
  {
    id: "assistant",
    title: "AI 与助手",
    icon: Bot,
    pages: ["chat", "mascot", "mascot-diary", "assistant-config"],
  },
  {
    id: "health",
    title: "健康",
    icon: Activity,
    pages: [
      "health",
      "health-physical",
      "health-mental",
      "health-social",
      "health-life",
      "quit",
      "quit-followups",
    ],
  },
  {
    id: "life",
    title: "记录与生活",
    icon: BookOpen,
    pages: [
      "diary",
      "life-map",
      "life-map-calendar",
      "life-map-assets",
      "life-map-places",
      "savings",
      "savings-ledger",
      "savings-settings",
      "blog",
    ],
  },
  {
    id: "more",
    title: "更多",
    icon: PanelsTopLeft,
    pages: [
      "mcp",
      "skills",
      "extensions",
      "schedule",
      "roles",
      "personalities",
      "tools",
      "context",
    ],
  },
  {
    id: "settings",
    title: "设置",
    icon: Settings,
    pages: ["settings"],
  },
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

export default function PerceptionOverview({
  search,
  scopes,
  options,
  onEdit,
}: {
  search: string;
  scopes: PerceptionScopes;
  options: PerceptionOption[];
  onEdit: (scope: PerceptionScope, button: HTMLButtonElement) => void;
}) {
  const [expanded, setExpanded] = useState<PerceptionScope | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const byId = new Map(options.map((o) => [o.id, o]));
  const global = scopes.global ?? [];
  const query = matchesCatalog(search, "感知范围") ? "" : search;
  const previousQuery = useRef(query);
  useEffect(() => {
    if (previousQuery.current === query) return;
    previousQuery.current = query;
    setCollapsed(new Set());
  }, [query]);
  function matchesItems(ids: string[]) {
    return ids.some((id) => {
      const item = byId.get(id);
      return item ? matchesPerception(query, item) : matchesCatalog(query, id);
    });
  }
  const showGlobal =
    matchesCatalog(query, "全局感知", "全局配置", "Global", "共用") ||
    matchesItems(global);
  const groupedPages = pageGroups
    .map((group) => ({
      ...group,
      entries: group.pages
        .map((page) => ({
          page,
          local: (scopes[page] ?? []).filter((id) => !global.includes(id)),
        }))
        .filter(
          ({ page, local }) =>
            matchesCatalog(query, productPages[page], page, "页面感知") ||
            matchesItems(local),
        ),
    }))
    .filter(({ entries }) => entries.length);
  function groupsWith(predicate: (local: string[]) => boolean) {
    return groupedPages
      .map((group) => ({
        ...group,
        entries: group.entries.filter(({ local }) => predicate(local)),
      }))
      .filter(({ entries }) => entries.length);
  }
  function countOf(groups: typeof groupedPages) {
    return groups.reduce((total, group) => total + group.entries.length, 0);
  }
  const filters = [
    { id: "all", title: "全部页面", groups: groupedPages },
    {
      id: "custom",
      title: "单独配置",
      groups: groupsWith((local) => local.length > 0),
    },
    {
      id: "shared",
      title: "沿用全局",
      groups: groupsWith((local) => !local.length),
    },
  ];

  function scopeRow(scope: PerceptionScope, local: string[]) {
    const common = scope === "global";
    const name = common ? "全局" : productPages[scope];
    const Icon = icons[scope] ?? PanelsTopLeft;
    const count = global.length + local.length;
    return (
      <Collapsible
        key={scope}
        render={<TableBody />}
        open={expanded === scope}
        onOpenChange={(open) => setExpanded(open ? scope : null)}
      >
        <TableRow className="perception-row cursor-pointer">
          <TableCell className="p-0 whitespace-normal">
            <div className="perception-scope">
              <span className="perception-icon">
                <Icon size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 wrap-anywhere">{name}</span>
              {common && <ChatCatalogKind kind="Global" />}
            </div>
          </TableCell>
          <TableCell className="perception-source">
            {common ? (
              "所有页面共用"
            ) : local.length ? (
              <span>单独配置 · +{local.length}</span>
            ) : (
              "沿用全局"
            )}
          </TableCell>
          <TableCell className="perception-count">{count} 项</TableCell>
          <TableCell className="perception-action">
            <div className="perception-actions">
              <Button
                size="sm"
                variant="ghost"
                type="button"
                className="perception-detail"
                aria-label={`${name}详情`}
                onClick={(event) => onEdit(scope, event.currentTarget)}
              >
                详情 <ChevronRight aria-hidden="true" data-icon="inline-end" />
              </Button>
              <CollapsibleTrigger
                className="perception-toggle"
                aria-label={name}
              >
                <ChevronDown
                  size={15}
                  className="shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </CollapsibleTrigger>
            </div>
          </TableCell>
        </TableRow>
        <TableRow>
          <TableCell colSpan={4} className="p-0 whitespace-normal">
            <CollapsibleContent>
              <div className="perception-summary">
                {!!global.length && (
                  <div>
                    <span>全局共用</span>
                    <ScopeTags ids={global} options={byId} />
                  </div>
                )}
                {!!local.length && (
                  <div>
                    <span>本页添加</span>
                    <ScopeTags ids={local} options={byId} />
                  </div>
                )}
                {!count && <p>暂无已选能力，可在「详情」中勾选。</p>}
              </div>
            </CollapsibleContent>
          </TableCell>
        </TableRow>
      </Collapsible>
    );
  }

  if (!showGlobal && !groupedPages.length) return <ChatCatalogNoResults />;
  return (
    <div className="perception-overview">
      {showGlobal && (
        <Table
          className="perception-table perception-global"
          aria-label="全局感知"
        >
          {scopeRow("global", [])}
        </Table>
      )}
      {!!groupedPages.length && (
        <Tabs defaultValue="all" className="gap-3">
          <TabsList
            variant="line"
            aria-label="页面感知"
            className="perception-tabs"
          >
            {filters.map(({ id, title, groups }) => (
              <TabsTrigger key={id} value={id}>
                {title}
                <span className="text-xs tabular-nums">{countOf(groups)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          {filters.map(({ id, groups }) => (
            <TabsContent key={id} value={id}>
              {groups.length ? (
                <Table aria-label="页面感知配置" className="perception-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">页面名称</TableHead>
                      <TableHead className="perception-source">
                        配置方式
                      </TableHead>
                      <TableHead className="perception-count">已选</TableHead>
                      <TableHead className="perception-action">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  {groups.map(({ id: groupId, title, icon: Icon, entries }) => (
                    <Collapsible
                      key={groupId}
                      render={<TableBody className="perception-group" />}
                      open={!collapsed.has(groupId)}
                      onOpenChange={(next) =>
                        setCollapsed((current) => {
                          const updated = new Set(current);
                          if (next) updated.delete(groupId);
                          else updated.add(groupId);
                          return updated;
                        })
                      }
                    >
                      <TableRow className="perception-group-row">
                        <TableCell
                          colSpan={4}
                          className="p-0 whitespace-normal"
                        >
                          <CollapsibleTrigger className="perception-group-toggle">
                            <Icon size={16} aria-hidden="true" />
                            <span className="perception-group-title">
                              {title}
                            </span>
                            <span className="perception-group-count">
                              {entries.length} 个页面
                            </span>
                            <ChevronDown size={15} aria-hidden="true" />
                          </CollapsibleTrigger>
                        </TableCell>
                      </TableRow>
                      <TableRow className="perception-group-panel-row">
                        <TableCell
                          colSpan={4}
                          className="p-0 whitespace-normal"
                        >
                          <CollapsibleContent className="perception-group-pages">
                            <table className="perception-table perception-pages">
                              {entries.map(({ page, local }) =>
                                scopeRow(page, local),
                              )}
                            </table>
                          </CollapsibleContent>
                        </TableCell>
                      </TableRow>
                    </Collapsible>
                  ))}
                </Table>
              ) : (
                <p
                  role="status"
                  className="py-12 text-center text-sm text-muted-foreground"
                >
                  {id === "custom"
                    ? "没有单独配置的页面"
                    : "没有仅沿用全局的页面"}
                </p>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}
