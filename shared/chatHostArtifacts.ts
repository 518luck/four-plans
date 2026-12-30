/** Shared by the Worker and the chat DockKit host-artifact tabs. */
export const CHAT_HOST_ARTIFACT_TYPES = ["slides", "design", "sheets"] as const;
export type ChatHostArtifactType = (typeof CHAT_HOST_ARTIFACT_TYPES)[number];

export const CHAT_HOST_ARTIFACT_DEFAULT_TITLES: Record<
  ChatHostArtifactType,
  string
> = {
  slides: "未命名幻灯片",
  design: "未命名设计",
  sheets: "未命名表格",
};

export const CHAT_HOST_ARTIFACT_TITLE_MAX = 200;
/** Host artifact ids (the upstream `ARTIFACT_ID` shape). */
export const CHAT_HOST_ARTIFACT_ID = /^art_[a-z0-9]{10,40}$/;

export function isChatHostArtifactType(
  value: unknown,
): value is ChatHostArtifactType {
  return (
    typeof value === "string" &&
    (CHAT_HOST_ARTIFACT_TYPES as readonly string[]).includes(value)
  );
}

export interface ChatHostArtifact {
  artifactId: string;
  sessionId: string;
  type: ChatHostArtifactType;
  title: string;
  createdAt: string;
  updatedAt: string;
}

/** One upstream archive kept verbatim in the private R2 bucket. */
export interface ChatHostArtifactArchive {
  name: string;
  size: number;
  etag: string;
  uploaded: string;
}

/** `GET /api/open-artifacts`: whether the private host is wired and who is signed in there. */
export interface OpenArtifactsStatus {
  configured: boolean;
  available: boolean;
  signedIn: boolean;
  user: string | null;
}

/** `OPEN_ARTIFACTS_ORIGIN`: an http(s) origin without a path, query or credentials. */
export function parseOpenArtifactsOrigin(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== "/" && url.pathname !== "")
    )
      return null;
    return new URL(url.origin);
  } catch {
    return null;
  }
}
