import { useId } from "react";
import PageLoading from "./PageLoading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import type { RuntimePlugins } from "../../shared/contracts";

export type RuntimePluginsCatalog = {
  items: RuntimePlugins | null;
  loadError: string;
  retry: () => void;
};

// Read-only list of the DSH plugins mounted in the chat Worker's Cordis host.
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
  const { items, loadError, retry } = catalog;
  const plugins =
    items?.plugins.filter((plugin) =>
      matchesCatalog(search, plugin.name, plugin.package, plugin.version),
    ) ?? [];
  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>运行时插件</h1>
        <p>
          四格计划聊天运行时通过 Cordis 挂载的 DSH 插件，只读
          {items &&
            ` · Cordis ${items.cordis} · 已挂载 ${items.plugins.length} 个`}
          。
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
        <Table aria-label="已挂载的运行时插件">
          <TableHeader>
            <TableRow>
              <TableHead>插件</TableHead>
              <TableHead>包名</TableHead>
              <TableHead>版本</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plugins.map((plugin) => (
              <TableRow key={plugin.package + ":" + plugin.name}>
                <TableCell className="font-medium">{plugin.name}</TableCell>
                <TableCell>
                  <code className="text-xs text-muted-foreground">
                    {plugin.package}
                  </code>
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                  {plugin.version}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
