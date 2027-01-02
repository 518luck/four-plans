import { useEffect, useSyncExternalStore } from "react";
import { createSnapshotStore } from "@deepseek-ai/dsh-client-store";
import type { OpenArtifactsStatus } from "../../../shared/chatHostArtifacts";
import { errorFields, logger } from "../../../shared/logger.ts";
import { ApiError, request } from "../api";

const unavailable: OpenArtifactsStatus = {
  configured: false,
  available: false,
  signedIn: false,
  user: null,
};

function statusOf(value: unknown): OpenArtifactsStatus {
  if (!value || typeof value !== "object") return unavailable;
  const status = value as Partial<OpenArtifactsStatus>;
  if (
    typeof status.configured !== "boolean" ||
    typeof status.available !== "boolean" ||
    typeof status.signedIn !== "boolean"
  )
    return unavailable;
  return {
    configured: status.configured,
    available: status.available,
    signedIn: status.signedIn,
    user: typeof status.user === "string" ? status.user : null,
  };
}

const store = createSnapshotStore<OpenArtifactsStatus | null>(null);
let pending: Promise<void> | null = null;

/** Reads whether the private artifact host is configured and who is signed in there. */
export function loadOpenArtifactsStatus(): Promise<void> {
  if (pending) return pending;
  pending = request<unknown>("/api/open-artifacts", {
    deferFailureLog: true,
  })
    .then((value) => store.set(statusOf(value)))
    .catch((error) => {
      logger.warn({
        event: "artifacts.status_failed",
        ...(error instanceof ApiError && {
          status: error.status,
          reason: error.reason,
          ...error.upstream,
        }),
        ...errorFields(error),
      });
      store.set(unavailable);
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

export function resetOpenArtifactsStatus() {
  pending = null;
  store.set(null);
}

export function useOpenArtifactsStatus(): OpenArtifactsStatus | null {
  const status = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    void loadOpenArtifactsStatus();
    const onVisible = () => {
      if (document.visibilityState === "visible")
        void loadOpenArtifactsStatus();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return status;
}

/** The Host's sign-in page, opened outside the iframe because it forbids framing. */
export function openArtifactsSignIn() {
  const here =
    window.location.pathname + window.location.search + window.location.hash;
  window.open(
    "/auth/sign-in?return_to=" + encodeURIComponent(here),
    "_blank",
    "noopener",
  );
}
