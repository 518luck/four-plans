import { useEffect, useState, type RefObject } from "react";
import { isTextProvider } from "./llmProviders";
import type {
  LlmProviderConfig,
  MascotChatSettings,
  MascotPersonaId,
} from "../../shared/contracts";
import {
  ApiError,
  getLlmProviders,
  getMascotSettings,
  saveMascotSettings,
} from "./api";

export function useMascotSettings(
  username: string | undefined,
  onUnauthorized: () => void,
  sessionGeneration: RefObject<number>,
) {
  const [providers, setProviders] = useState<LlmProviderConfig[] | null>(null);
  const [settings, setSettings] = useState<MascotChatSettings | null>(null);
  const [providerLoadError, setProviderLoadError] = useState("");
  const [settingsLoadError, setSettingsLoadError] = useState("");
  const [saveError, setSaveError] = useState<{
    field: "chat" | "personality";
    message: string;
  } | null>(null);
  const [pendingSettings, setPendingSettings] =
    useState<MascotChatSettings | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const saving = pendingSettings !== null;

  useEffect(() => {
    if (username) return;
    setProviders(null);
    setSettings(null);
    setProviderLoadError("");
    setSettingsLoadError("");
    setSaveError(null);
    setPendingSettings(null);
  }, [username]);

  useEffect(() => {
    if (!username || providers !== null) return;
    let active = true;
    setProviderLoadError("");
    void getLlmProviders()
      .then(({ providers }) => {
        if (active) setProviders(providers);
      })
      .catch((error: Error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setProviderLoadError(error.message);
      });
    return () => {
      active = false;
    };
  }, [username, providers, reloadCount, onUnauthorized]);

  useEffect(() => {
    if (!username || settings !== null) return;
    let active = true;
    setSettingsLoadError("");
    void getMascotSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch((error: Error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setSettingsLoadError(error.message);
      });
    return () => {
      active = false;
    };
  }, [username, settings, reloadCount, onUnauthorized]);

  async function save(next: MascotChatSettings) {
    if (saving) return;
    const generation = sessionGeneration.current;
    setPendingSettings(next);
    setSaveError(null);
    try {
      const saved = await saveMascotSettings(next);
      if (generation === sessionGeneration.current) setSettings(saved);
    } catch (error) {
      if (generation !== sessionGeneration.current) return;
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        setSaveError({
          field:
            next.personality !== settings?.personality ? "personality" : "chat",
          message: (error as Error).message,
        });
    } finally {
      if (generation === sessionGeneration.current) setPendingSettings(null);
    }
  }

  const available = providers?.filter(isTextProvider) ?? [];
  const bound = Boolean(
    settings?.model && available.some(({ id }) => id === settings.providerId),
  );

  function changePersona(persona: MascotPersonaId) {
    if (!settings || persona === settings.persona) return;
    const binding =
      providers !== null && !bound ? { providerId: "", model: "" } : settings;
    void save({ ...settings, ...binding, persona });
  }

  return {
    providers,
    setProviders,
    available,
    providerLoadError,
    settings,
    settingsLoadError,
    saveError,
    saving,
    selectedPersona:
      pendingSettings?.persona ?? settings?.persona ?? "quit_coach",
    selectedPersonality: pendingSettings?.personality ?? settings?.personality,
    reload: () => setReloadCount((count) => count + 1),
    save,
    changePersona,
  };
}

export type MascotSettingsState = ReturnType<typeof useMascotSettings>;
