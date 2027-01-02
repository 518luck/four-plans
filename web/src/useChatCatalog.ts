import { useEffect, useState } from "react";
import { toast } from "@/components/ui/toast";
import type {
  AiChatSkillSummary,
  AiChatToolPatch,
  RuntimePluginPatch,
} from "../../shared/contracts";
import type { McpConfig } from "../../shared/mcpConfig.mts";
import {
  ApiError,
  listChatTools,
  listRuntimePlugins,
  updateChatTool,
  updateRuntimePlugin,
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

export type McpCatalog = ReturnType<typeof useChatCatalog<McpConfig>>;

export type SkillCatalog = ReturnType<
  typeof useChatCatalog<AiChatSkillSummary[]>
>;

export function useToolCatalog(visible: boolean, onUnauthorized: () => void) {
  const catalog = useChatCatalog(visible, listChatTools, onUnauthorized);
  const [saving, setSaving] = useState(false);
  async function save(patch: AiChatToolPatch) {
    setSaving(true);
    try {
      catalog.setItems(await updateChatTool(patch));
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        toast.add({
          type: "error",
          title: (cause as Error).message,
          timeout: 6500,
        });
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { ...catalog, saving, save };
}

export function useRuntimePluginsCatalog(
  visible: boolean,
  onUnauthorized: () => void,
) {
  const catalog = useChatCatalog(visible, listRuntimePlugins, onUnauthorized);
  const [saving, setSaving] = useState(false);
  async function save(patch: RuntimePluginPatch) {
    setSaving(true);
    try {
      catalog.setItems(await updateRuntimePlugin(patch));
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        toast.add({
          type: "error",
          title: (cause as Error).message,
          timeout: 6500,
        });
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { ...catalog, saving, save };
}
