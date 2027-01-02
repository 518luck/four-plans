import { useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import PageLoading from "./PageLoading";
import Modal from "./Modal";
import { FilterToggleGroup } from "./interactions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import type {
  RuntimePlugin,
  RuntimePluginPatch,
  RuntimePlugins,
} from "../../shared/contracts";

export type RuntimePluginsCatalog = {
  items: RuntimePlugins | null;
  loadError: string;
  retry: () => void;
  saving: boolean;
  save: (patch: RuntimePluginPatch) => Promise<boolean>;
};

export type RuntimePluginFilter = "all" | "switchable" | "fixed";

export type RuntimePluginFilterOption = {
  value: RuntimePluginFilter;
  label: string;
  entries: RuntimePlugin[];
};

export function runtimePluginFilterOptions(
  plugins: RuntimePlugin[],
  search: string,
): RuntimePluginFilterOption[] {
  const matches = plugins.filter((plugin) =>
    matchesCatalog(
      search,
      plugin.name,
      plugin.package,
      plugin.version,
      plugin.description,
    ),
  );
  return (
    [
      { value: "all", label: "全部", entries: matches },
      {
        value: "switchable",
        label: "可开关",
        entries: matches.filter((plugin) => !plugin.fixed),
      },
      {
        value: "fixed",
        label: "核心固定",
        entries: matches.filter((plugin) => plugin.fixed),
      },
    ] as const
  ).filter(({ entries }) => entries.length);
}

export function RuntimePluginFilters({
  plugins,
  search,
  value,
  onChange,
}: {
  plugins: RuntimePlugin[];
  search: string;
  value: RuntimePluginFilter;
  onChange: (value: RuntimePluginFilter) => void;
}) {
  const reducedMotion = useReducedMotion();
  const filters = runtimePluginFilterOptions(plugins, search);
  const active = filters.find((option) => option.value === value) ?? filters[0];
  if (!active) return null;
  return (
    <FilterToggleGroup<RuntimePluginFilter>
      className="ai-chat-catalog-filter"
      ariaLabel="按控制方式筛选运行时插件"
      activeIndicator={
        <motion.span
          aria-hidden="true"
          className="ai-chat-catalog-filter-indicator"
          layoutId={
            reducedMotion ? undefined : "runtime-plugin-filter-indicator"
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: "tween", duration: 0.22, ease: "easeOut" }
          }
        />
      }
      items={filters.map(({ value, label, entries }) => ({
        value,
        label,
        count: entries.length,
      }))}
      value={active.value}
      onChange={onChange}
    />
  );
}

const pluginGroups = [
  {
    id: "switchable",
    label: "可开关",
    hint: "开关立即生效，刷新后保持",
    fixed: false,
  },
  {
    id: "fixed",
    label: "核心固定",
    hint: "由系统管理，不能在这里关闭",
    fixed: true,
  },
] as const;

// Lists the DSH plugins mounted in the chat Worker's Cordis host. Switchable
// plugins (no one injects what they provide) can be turned off and back on
// without blocking the host; core-fixed plugins stay on and are listed after
// them. Clicking a plugin opens its details, including the package metadata.
export default function RuntimePluginsPanel({
  visible,
  search,
  filter,
  catalog,
}: {
  visible: boolean;
  search: string;
  filter: RuntimePluginFilter;
  catalog: RuntimePluginsCatalog;
}) {
  const headingId = useId();
  const [detailName, setDetailName] = useState<string>();
  if (!visible) return null;
  const { items, loadError, retry, saving, save } = catalog;
  const detail = items?.plugins.find((plugin) => plugin.name === detailName);
  const filters = runtimePluginFilterOptions(items?.plugins ?? [], search);
  const active = filters.find(({ value }) => value === filter) ?? filters[0];
  const groups = active
    ? pluginGroups
        .map((group) => ({
          ...group,
          entries: active.entries.filter(
            (plugin) => plugin.fixed === group.fixed,
          ),
        }))
        .filter(({ entries }) => entries.length)
    : [];
  const enabled = items?.plugins.filter((plugin) => plugin.enabled).length;
  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>运行时插件</h1>
        <p>
          四格计划聊天运行时通过 Cordis 挂载的 DSH 插件
          {items &&
            ` · Cordis ${items.cordis} · 已启用 ${enabled} / ${items.plugins.length} 个`}
          。点击插件查看详情。
        </p>
      </header>
      {loadError && (
        <Alert variant="destructive">
          <AlertDescription>
            {loadError}
            {!items && (
              <Button variant="outline" size="sm" type="button" onClick={retry}>
                重试
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!items && !loadError && <PageLoading>正在读取运行时插件…</PageLoading>}
      {items && !filters.length && <ChatCatalogNoResults />}
      {groups.length > 0 && (
        <Table
          className="ai-chat-runtime-plugin-table"
          aria-label="运行时插件列表"
        >
          <TableHeader>
            <TableRow>
              <TableHead>插件</TableHead>
              <TableHead>说明</TableHead>
              <TableHead>启用</TableHead>
            </TableRow>
          </TableHeader>
          {groups.map((group) => (
            <TableBody key={group.id}>
              <TableRow>
                <TableHead scope="rowgroup" colSpan={3}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{group.label}</span>{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {group.entries.length} 项 · {group.hint}
                    </span>
                    <span className="ml-1 h-px min-w-6 flex-1 bg-border" />
                  </div>
                </TableHead>
              </TableRow>
              {group.entries.map((plugin) => (
                <TableRow key={plugin.name} className="relative cursor-pointer">
                  <TableCell className="font-medium">
                    <Button
                      type="button"
                      variant="link"
                      className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                      aria-label={`插件详情：${plugin.name}`}
                      aria-haspopup="dialog"
                      disabled={saving}
                      onClick={() => setDetailName(plugin.name)}
                    />
                    {plugin.name}
                  </TableCell>
                  <TableCell
                    id={`${headingId}-${plugin.name}`}
                    className="whitespace-normal wrap-anywhere"
                  >
                    {plugin.description}
                  </TableCell>
                  <TableCell className="relative text-center">
                    <Switch
                      aria-label={
                        plugin.fixed
                          ? `${plugin.name}（核心固定，不可关闭）`
                          : plugin.name
                      }
                      aria-describedby={`${headingId}-${plugin.name}`}
                      checked={plugin.enabled}
                      disabled={plugin.fixed || saving}
                      onCheckedChange={(checked) =>
                        void save({ name: plugin.name, enabled: checked })
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetailName(undefined)}>
          <div className="flex min-h-full flex-col gap-4 p-5 text-sm sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">
                {detail.fixed ? "核心固定" : "可开关"}
              </Badge>
              <Badge variant={detail.enabled ? "default" : "outline"}>
                {detail.enabled ? "已启用" : "已关闭"}
              </Badge>
              <Switch
                className="ml-auto"
                aria-label={
                  detail.fixed
                    ? `${detail.name}（核心固定，不可关闭）`
                    : detail.name
                }
                checked={detail.enabled}
                disabled={detail.fixed || saving}
                onCheckedChange={(checked) =>
                  void save({ name: detail.name, enabled: checked })
                }
              />
            </div>
            <dl className="flex flex-col gap-4">
              <div className="grid gap-1">
                <dt className="font-medium">用途</dt>
                <dd className="leading-relaxed text-muted-foreground wrap-anywhere">
                  {detail.description}
                </dd>
              </div>
              <div className="grid gap-1">
                <dt className="font-medium">Cordis 运行时名</dt>
                <dd className="text-muted-foreground">
                  <code className="font-mono text-xs wrap-anywhere">
                    {detail.name}
                  </code>
                </dd>
              </div>
              <div className="grid gap-1">
                <dt className="font-medium">npm 包名</dt>
                <dd className="text-muted-foreground">
                  <code className="font-mono text-xs wrap-anywhere">
                    {detail.package}
                  </code>
                </dd>
              </div>
              <div className="grid gap-1">
                <dt className="font-medium">版本</dt>
                <dd className="font-mono text-xs text-muted-foreground">
                  {detail.version}
                </dd>
              </div>
            </dl>
            <p className="rounded-lg bg-muted p-3 leading-relaxed text-muted-foreground">
              {detail.fixed
                ? "由四格计划核心在启动时挂载，不能在这里关闭。"
                : "开关会立即挂载或卸载插件，刷新后保持当前选择。"}
            </p>
            {saving && (
              <p role="status" className="ai-chat-catalog-message">
                正在保存…
              </p>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
