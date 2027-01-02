export type FileFormat = "docx" | "xlsx" | "pptx" | "pdf";

export type ChatArtifact = {
  name: string;
  original?: true;
  url: string;
  format: FileFormat;
};

export type DeliveryFile = Omit<ChatArtifact, "format"> & {
  format: FileFormat | "log";
};

export type ReplyDelivery = {
  body: string;
  files: DeliveryFile[];
  zip?: string;
};

const artifactRoot = "/api/chat/artifacts/";
const linkedFile =
  /^\[([\p{L}\p{N}_.-]+\.(docx|xlsx|pptx|pdf|log))\]\((\/api\/chat\/artifacts\/([a-f0-9]+)\/([^)]+))\)/iu;
const spillName = /^command-output-[1-9][0-9]*\.log$/;
const linkedZip =
  /^\[打包下载 ZIP\]\((\/api\/chat\/artifacts\/([a-f0-9]+))\)$/u;

// Split the delivery links appended by artifactLinks from the end of a reply.
// Only a complete trailing block becomes cards; other links stay Markdown.
export function splitReplyDelivery(content: string): ReplyDelivery {
  const text = { body: content, files: [] };
  const boundary = content.lastIndexOf("\n\n");
  if (boundary < 0) return text;
  let rest = content.slice(boundary + 2);
  if (!rest || rest.includes("\n")) return text;
  const files: DeliveryFile[] = [];
  let id: string | undefined;
  let zip: string | undefined;
  while (rest) {
    const link = rest.match(linkedFile);
    if (link) {
      const [, name, format, url, linkId, encoded] = link;
      if (format.toLowerCase() === "log" && !spillName.test(name)) return text;
      if (
        encoded !== encodeURIComponent(name) ||
        url !== artifactRoot + linkId + "/" + encoded ||
        (id && id !== linkId)
      )
        return text;
      id = linkId;
      if (!files.some((file) => file.url === url))
        files.push({
          name,
          url,
          format: format.toLowerCase() as DeliveryFile["format"],
        });
      rest = rest.slice(link[0].length);
      if (!rest) break;
      if (!rest.startsWith(" · ")) return text;
      rest = rest.slice(3);
      if (!rest) return text;
      continue;
    }
    const archive = rest.match(linkedZip);
    if (!archive || files.length < 2 || archive[2] !== id) return text;
    zip = archive[1];
    rest = "";
  }
  if (!files.length) return text;
  return { body: content.slice(0, boundary), files, zip };
}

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
        format: format.toLowerCase() as FileFormat,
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
