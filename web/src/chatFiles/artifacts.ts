import { request } from "../api.ts";

export type ArtifactFile = { data: ArrayBuffer; etag: string };

export function loadArtifact(url: string, signal: AbortSignal) {
  return request(url, { signal }, async (response): Promise<ArtifactFile> => ({
    data: await response.arrayBuffer(),
    etag: response.headers.get("ETag") ?? "",
  }));
}

export function saveArtifact(url: string, data: ArrayBuffer, etag: string) {
  return request(
    url,
    {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", "If-Match": etag },
      body: data,
    },
    async (response): Promise<ArtifactFile> => ({
      data,
      etag: response.headers.get("ETag") ?? "",
    }),
  );
}

export type ChatArtifact = {
  name: string;
  url: string;
  format: "docx" | "xlsx" | "pptx" | "pdf";
};

// Only open the delivery links appended by artifactLinks for this reply.
export function replyFiles(message: {
  id: string;
  role: string;
  content: string;
}) {
  const files: ChatArtifact[] = [];
  if (message.role !== "assistant") return files;
  for (const [, name, format, url] of message.content.matchAll(
    /\[([\p{L}\p{N}_.-]+\.(docx|xlsx|pptx|pdf))\]\((\/api\/chat\/artifacts\/[a-f0-9]+\/[^)]+)\)/giu,
  )) {
    if (
      url !==
      "/api/chat/artifacts/" + message.id + "/" + encodeURIComponent(name)
    )
      continue;
    if (!files.some((f) => f.url === url))
      files.push({
        name,
        url,
        format: format.toLowerCase() as ChatArtifact["format"],
      });
  }
  return files;
}
