import { useEffect, useState } from "react";
import type {
  AiChatSkillSummary,
  AiChatToolPatch,
} from "../../shared/contracts";
import type { McpConfig } from "../../shared/mcpConfig.mts";
import {
  ApiError,
  jsonBody,
  listChatTools,
  request,
  updateChatTool,
} from "./api";

export function useChatCatalog<T>(
  visible: boolean,
  load: (signal: AbortSignal) => Promise<T>,
  onUnauthorized: () => void,
) {
  const [items, setItems] = useState<T | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible || items !== null) return;
    const controller = new AbortController();
    setLoadError("");
    void load(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setItems(result);
      },
      (error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setLoadError(error.message);
      },
    );
    return () => controller.abort();
  }, [visible, load, items, attempt, onUnauthorized]);

  return {
    items,
    setItems,
    loadError,
    retry: () => setAttempt((value) => value + 1),
  };
}

const mcpEndpoint = "/api/settings/mcp";

function loadMcpConfig(signal: AbortSignal) {
  return request<McpConfig>(mcpEndpoint, { signal });
}

export type McpCatalog = ReturnType<typeof useMcpCatalog>;

export function useMcpCatalog(visible: boolean, onUnauthorized: () => void) {
  const catalog = useChatCatalog(visible, loadMcpConfig, onUnauthorized);
  // PUT 替换整份配置。感知范围的两个分组和 MCP 页必须共用保存状态。
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  async function save(next: McpConfig) {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const saved = await request<McpConfig>(mcpEndpoint, {
        method: "PUT",
        body: jsonBody(next),
      });
      catalog.setItems(saved);
      return saved;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setSaveError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return { ...catalog, saving, saveError, setSaveError, save };
}

export type SkillCatalog = ReturnType<
  typeof useChatCatalog<AiChatSkillSummary[]>
>;

export function useToolCatalog(visible: boolean, onUnauthorized: () => void) {
  const catalog = useChatCatalog(visible, listChatTools, onUnauthorized);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(patch: AiChatToolPatch) {
    setSaving(true);
    setError("");
    try {
      catalog.setItems(await updateChatTool(patch));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return { ...catalog, saving, error, setError, save };
}
