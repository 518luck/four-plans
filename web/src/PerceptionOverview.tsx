import { useState } from "react";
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
  const rows = pages
    .map((page) => ({
      page,
      local: (scopes[page] ?? []).filter((id) => !global.includes(id)),
    }))
    .filter(
      ({ page, local }) =>
        matchesCatalog(query, productPages[page], page, "页面感知") ||
        matchesItems(local),
    );
  const filters = [
    { id: "all", title: "全部页面", entries: rows },
    {
      id: "custom",
      title: "单独配置",
      entries: rows.filter(({ local }) => local.length),
    },
    {
      id: "shared",
      title: "沿用全局",
      entries: rows.filter(({ local }) => !local.length),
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
            <CollapsibleTrigger className="perception-toggle" aria-label={name}>
              <ChevronDown
                size={15}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="perception-icon">
                <Icon size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 wrap-anywhere">{name}</span>
              {common && <ChatCatalogKind kind="Global" />}
            </CollapsibleTrigger>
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
            <Button
              size="sm"
              variant="ghost"
              type="button"
              aria-label={`${name}详情`}
              onClick={(event) => onEdit(scope, event.currentTarget)}
            >
              详情 <ChevronRight aria-hidden="true" data-icon="inline-end" />
            </Button>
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

  if (!showGlobal && !rows.length) return <ChatCatalogNoResults />;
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
      {!!rows.length && (
        <Tabs defaultValue="all" className="gap-3">
          <TabsList
            variant="line"
            aria-label="页面感知"
            className="perception-tabs"
          >
            {filters.map(({ id, title, entries }) => (
              <TabsTrigger key={id} value={id}>
                {title}
                <span className="text-xs tabular-nums">{entries.length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          {filters.map(({ id, entries }) => (
            <TabsContent key={id} value={id}>
              {entries.length ? (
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
                  {entries.map(({ page, local }) => scopeRow(page, local))}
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
