import { useId } from "react";
import PageLoading from "./PageLoading";
import { Alert, AlertDescription } from "@/components/ui/alert";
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

// Lists the DSH plugins mounted in the chat Worker's Cordis host. Fixed
// plugins stay on; optional plugins (no one injects what they provide) can be
// switched off and back on without blocking the host.
export default function RuntimePluginsPanel({
  visible,
  search,
  catalog,
}: {
  visible: boolean;
  search: string;
  catalog: RuntimePluginsCatalog;
}) {
  const headingId = useId();
  if (!visible) return null;
  const { items, loadError, retry, saving, save } = catalog;
  const plugins =
    items?.plugins.filter((plugin) =>
      matchesCatalog(
        search,
        plugin.name,
        plugin.package,
        plugin.version,
        plugin.description,
      ),
    ) ?? [];
  const enabled = items?.plugins.filter((plugin) => plugin.enabled).length;
  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>运行时插件</h1>
        <p>
          四格计划聊天运行时通过 Cordis 挂载的 DSH 插件
          {items &&
            ` · Cordis ${items.cordis} · 已启用 ${enabled} / ${items.plugins.length} 个`}
          。固定插件不可关闭，其余开关立即生效。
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
      {items && !plugins.length && <ChatCatalogNoResults />}
      {plugins.length > 0 && (
        <Table aria-label="运行时插件列表">
          <TableHeader>
            <TableRow>
              <TableHead>插件</TableHead>
              <TableHead>包名</TableHead>
              <TableHead>版本</TableHead>
              <TableHead>说明</TableHead>
              <TableHead>启用</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plugins.map((plugin) => (
              <TableRow key={plugin.name}>
                <TableCell className="font-medium">{plugin.name}</TableCell>
                <TableCell>
                  <code className="text-xs text-muted-foreground">
                    {plugin.package}
                  </code>
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                  {plugin.version}
                </TableCell>
                <TableCell
                  id={`${headingId}-${plugin.name}`}
                  className="whitespace-normal wrap-anywhere"
                >
                  {plugin.description}
                </TableCell>
                <TableCell className="text-center">
                  <Switch
                    aria-label={
                      plugin.fixed
                        ? `${plugin.name}（固定插件，不可关闭）`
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
        </Table>
      )}
    </section>
  );
}
