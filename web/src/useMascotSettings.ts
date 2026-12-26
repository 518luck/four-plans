import { useEffect, useMemo, useState, type RefObject } from "react";
import { featureModel } from "../../shared/modelDefaults.mts";
import { isTextProvider } from "./llmProviders";
import type {
  AiChatRole,
  AiChatRoleInput,
  LlmProviderConfig,
  MascotChatSettings,
} from "../../shared/contracts";
import {
  ApiError,
  getLlmProviders,
  getMascotSettings,
  listAiChatRoles,
  saveAiChatRole,
  saveMascotSettings,
  setAiChatRoleEnabled,
} from "./api";

type SaveField =
  | "chat"
  | "defaultModel"
  | "personality"
  | "personalityCatalog"
  | "mascotRole"
  | "personalDiaryAccess"
  | "memory";

export function useMascotSettings(
  username: string | undefined,
  onUnauthorized: () => void,
  sessionGeneration: RefObject<number>,
) {
  const [providers, setProviders] = useState<LlmProviderConfig[] | null>(null);
  const [settings, setSettings] = useState<MascotChatSettings | null>(null);
  const [roles, setRoles] = useState<AiChatRole[] | null>(null);
  const [roleLoadError, setRoleLoadError] = useState("");
  const [providerLoadError, setProviderLoadError] = useState("");
  const [settingsLoadError, setSettingsLoadError] = useState("");
  const [saveError, setSaveError] = useState<{
    field: SaveField;
    message: string;
  } | null>(null);
  const [pendingSettings, setPendingSettings] =
    useState<Partial<MascotChatSettings> | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const saving = pendingSettings !== null;

  useEffect(() => {
    if (username) return;
    setProviders(null);
    setSettings(null);
    setRoles(null);
    setRoleLoadError("");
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

  useEffect(() => {
    if (!username || roles !== null) return;
    const controller = new AbortController();
    setRoleLoadError("");
    void listAiChatRoles(controller.signal).then(
      ({ roles }) => {
        if (!controller.signal.aborted) setRoles(roles);
      },
      (error: Error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setRoleLoadError(error.message);
      },
    );
    return () => controller.abort();
  }, [username, roles, reloadCount, onUnauthorized]);

  async function updateRole(request: Promise<AiChatRole>) {
    const generation = sessionGeneration.current;
    const saved = await request;
    if (generation === sessionGeneration.current) {
      setRoles((roles) => {
        const current = roles ?? [];
        return current.some(({ id }) => id === saved.id)
          ? current.map((entry) => (entry.id === saved.id ? saved : entry))
          : [...current, saved];
      });
    }
    return saved;
  }

  async function save(
    next: Partial<MascotChatSettings>,
    field: SaveField = "chat",
  ): Promise<boolean> {
    if (saving) return false;
    const generation = sessionGeneration.current;
    setPendingSettings(next);
    setSaveError(null);
    try {
      const saved = await saveMascotSettings(next);
      if (generation !== sessionGeneration.current) return false;
      setSettings(saved);
      return true;
    } catch (error) {
      if (generation !== sessionGeneration.current) return false;
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        setSaveError({
          field,
          message: (error as Error).message,
        });
      return false;
    } finally {
      if (generation === sessionGeneration.current) setPendingSettings(null);
    }
  }

  const available = useMemo(
    () => providers?.filter(isTextProvider) ?? [],
    [providers],
  );
  const smallTalk = settings && featureModel(settings, "smallTalk");
  const smallTalkReady = Boolean(
    smallTalk?.model && available.some(({ id }) => id === smallTalk.providerId),
  );

  function changePersona(persona: string) {
    if (!settings || persona === settings.persona) return;
    void save({ persona });
  }

  function changeMascotPersona(mascotPersona: string) {
    if (!settings || mascotPersona === (settings.mascotPersona ?? "")) return;
    void save({ mascotPersona }, "mascotRole");
  }

  return {
    providers,
    setProviders,
    available,
    smallTalkReady,
    providerLoadError,
    settings,
    settingsLoadError,
    roles,
    roleLoadError,
    saveRole: (input: AiChatRoleInput, id?: string) =>
      updateRole(saveAiChatRole(input, id)),
    setRoleEnabled: (id: string, enabled: boolean) =>
      updateRole(setAiChatRoleEnabled(id, enabled)),
    saveError,
    saving,
    selectedPersona:
      pendingSettings?.persona ?? settings?.persona ?? "quit_coach",
    selectedMascotPersona:
      pendingSettings?.mascotPersona ?? settings?.mascotPersona ?? "",
    selectedPersonality: pendingSettings?.personality ?? settings?.personality,
    reload: () => setReloadCount((count) => count + 1),
    save,
    changePersona,
    changeMascotPersona,
  };
}

export type MascotSettingsState = ReturnType<typeof useMascotSettings>;
