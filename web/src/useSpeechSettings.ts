import { useEffect, useState, type RefObject } from "react";
import type { SpeechBinding } from "../../shared/contracts";
import { ApiError, request } from "./api";

const path = "/api/assistant/speech/settings";

export function useSpeechSettings(
  username: string | undefined,
  onUnauthorized: () => void,
  generation: RefObject<number>,
) {
  const [binding, setBinding] = useState<SpeechBinding | null>();
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setBinding(undefined);
    setLoadError("");
    if (username)
      void request<SpeechBinding | null>(path)
        .then((value) => {
          if (active) setBinding(value);
        })
        .catch((error: Error) => {
          if (!active) return;
          if (error instanceof ApiError && error.status === 401)
            onUnauthorized();
          else setLoadError(error.message);
        });
    return () => {
      active = false;
    };
  }, [username, onUnauthorized, revision]);

  async function save(next: SpeechBinding) {
    const current = generation.current;
    try {
      const saved = await request<SpeechBinding>(path, {
        method: "PUT",
        body: JSON.stringify(next),
      });
      if (current === generation.current) setBinding(saved);
    } catch (error) {
      if (
        current === generation.current &&
        error instanceof ApiError &&
        error.status === 401
      )
        onUnauthorized();
      throw error;
    }
  }

  return {
    binding,
    loadError,
    reload: () => setRevision((value) => value + 1),
    save,
  };
}

export type SpeechSettingsState = ReturnType<typeof useSpeechSettings>;
