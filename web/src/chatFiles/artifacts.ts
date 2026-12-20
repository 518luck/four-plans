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
