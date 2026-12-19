import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isActiveMcpServer, type McpConfig } from "../../shared/mcpConfig.mts";
import type { McpCatalogEntry } from "./chatCatalog";
import {
  mcpConnections,
  parseMcpServerDraft,
  sameMcpConnection,
} from "./mcpConnections";
import McpToolPicker from "./McpToolPicker";
import { PrincipleModal } from "./ChatPrinciple";
import McpPrinciple from "./McpPrinciple";

const example = JSON.stringify(
  { mcpServers: { notes: { url: "https://notes.example.com/mcp" } } },
  null,
  2,
);

export default function McpServerEditor({
  config,
  entry,
  initialSearch,
  saving,
  saveError,
  onClose,
  onRefresh,
  onSave,
}: {
  config: McpConfig;
  entry?: McpCatalogEntry;
  initialSearch: string;
  saving: boolean;
  saveError: string;
  onClose: () => void;
  onRefresh: (name: string) => void;
  onSave: (config: McpConfig, changedName?: string) => void;
}) {
  const server = entry?.server;
  const allowed = entry?.allowed ?? [];
  const [displayName, setDisplayName] = useState(server?.displayName);
  const [description, setDescription] = useState(server?.description ?? "");
  const [source, setSource] = useState(() =>
    entry ? JSON.stringify(mcpConnections(config, entry.name), null, 2) : "",
  );
  const [selection, setSelection] = useState(() => new Set(allowed));
  const draft = useMemo<{
    name?: string;
    server?: McpCatalogEntry["server"];
    error?: string;
  }>(() => {
    if (!entry?.name && !source.trim()) return {};
    try {
      return parseMcpServerDraft(source, config, entry?.name);
    } catch (cause) {
      return { error: (cause as Error).message };
    }
  }, [config, entry?.name, source]);

  const name = entry?.name ?? draft.name ?? "";
  const nameValue = displayName ?? name;
  const label = nameValue.trim();
  const invalidName = displayName !== undefined && !label;
  const summary = description.trim();
  const changedServer =
    draft.server &&
    draft.server !== server &&
    (!server || !sameMcpConnection(server, draft.server))
      ? draft.server
      : undefined;
  const selectionChanged =
    selection.size !== allowed.length ||
    allowed.some((item) => !selection.has(item));
  const dirty =
    draft.server !== server ||
    selectionChanged ||
    label !== (server?.displayName || name) ||
    summary !== (server?.description ?? "");
  const selectionPending =
    selectionChanged &&
    !changedServer &&
    (!entry?.catalog || !!entry.catalog.error);
  const discoverAfterSave = changedServer
    ? isActiveMcpServer(changedServer)
    : !entry;

  function save() {
    if (!draft.server || !label) return;
    const edited = { ...draft.server };
    if (label !== name) edited.displayName = label;
    else delete edited.displayName;
    if (summary) edited.description = summary;
    else delete edited.description;
    if (selectionChanged && !changedServer && isActiveMcpServer(edited))
      edited.allowedTools = [...selection];
    onSave(
      {
        ...config,
        mcpServers: { ...config.mcpServers, [name]: edited },
      },
      changedServer ? name : undefined,
    );
  }

  return (
    <PrincipleModal
      title={entry ? "编辑 MCP 服务" : "连接 MCP"}
      onClose={onClose}
      principle={<McpPrinciple />}
    >
      <div className="editor-form mcp-server-editor flex min-h-full flex-col">
        <FieldGroup className="grow gap-3">
          <Field className="gap-2" data-invalid={invalidName}>
            <FieldLabel htmlFor="mcp-server-name">名称</FieldLabel>
            <Input
              id="mcp-server-name"
              value={nameValue}
              placeholder="默认使用 JSON 中的服务标识"
              readOnly={saving}
              required
              aria-invalid={invalidName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </Field>
          <Field className="gap-2">
            <FieldLabel htmlFor="mcp-server-description">描述</FieldLabel>
            <Textarea
              id="mcp-server-description"
              className="min-h-10 max-h-30 resize-y"
              rows={1}
              placeholder="简要说明服务的用途（可选）"
              value={description}
              readOnly={saving}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <Field className="mcp-config-label grow" data-invalid={!!draft.error}>
            <FieldLabel htmlFor="mcp-server-json">JSON 配置</FieldLabel>
            <Textarea
              id="mcp-server-json"
              className="grow"
              placeholder={example}
              value={source}
              readOnly={saving}
              onChange={(event) => setSource(event.target.value)}
              aria-invalid={!!draft.error}
              aria-describedby={draft.error ? "mcp-server-error" : undefined}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
            />
            {draft.error && (
              <p
                role="alert"
                id="mcp-server-error"
                className="ai-chat-catalog-error"
              >
                {draft.error}
              </p>
            )}
          </Field>
          <McpToolPicker
            entry={entry}
            initialSearch={initialSearch}
            saving={saving || !!draft.error}
            selection={selection}
            setSelection={setSelection}
            onRefresh={onRefresh}
            changedServer={changedServer}
          />
        </FieldGroup>
        <footer className="modal-footer">
          {saveError && (
            <p
              role="alert"
              className="ai-chat-catalog-error mr-auto self-center"
            >
              {saveError}
            </p>
          )}
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              saving || !dirty || !label || !draft.server || selectionPending
            }
            onClick={save}
          >
            {saving
              ? "正在保存…"
              : discoverAfterSave
                ? "保存并抓取工具"
                : "保存"}
          </Button>
        </footer>
      </div>
    </PrincipleModal>
  );
}
