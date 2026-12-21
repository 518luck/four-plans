export type ChatArtifact = {
  name: string;
  original?: true;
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

// An upload remains read-only even if its name matches a generated file.
export function originalFile(
  session: string,
  file: { name: string; path: string },
): ChatArtifact | undefined {
  const format = file.name.split(".").pop()?.toLowerCase();
  if (
    format !== "docx" &&
    format !== "xlsx" &&
    format !== "pdf" &&
    format !== "pptx"
  )
    return;
  return {
    original: true,
    name: file.name,
    format,
    url: "/api/chat/sessions/" + session + "/originals/" + file.path,
  };
}
