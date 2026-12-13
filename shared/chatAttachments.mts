export interface ChatTextFile {
  name: string;
  text: string;
}

export interface ChatAttachment {
  path: string;
  name: string;
  lines: number;
  size: number;
}

export const maxAttachmentBytes = 512 * 1024;
export const maxAttachments = 4;
export const textFileTypes = ".txt,.md,.log,.csv,.json";

export function attachLongPaste(text: string) {
  return (
    text.trim() !== "" &&
    (Array.from(text).length >= 2000 || text.split(/\r\n?|\n/, 12).length >= 12)
  );
}

export function attachmentError(files: ChatTextFile[]) {
  if (files.length > maxAttachments) return "每条消息最多添加 4 个附件";
  let bytes = 0;
  for (const { name, text } of files) {
    if (
      !name.trim() ||
      name.length > 120 ||
      /[\/\\\x00-\x1f]/.test(name) ||
      !textFileTypes.split(",").some((ext) => name.toLowerCase().endsWith(ext))
    )
      return "请选择文件名不超过 120 字的 TXT、MD、LOG、CSV 或 JSON 文件";
    if (!text.trim() || text.includes("\0")) return "请添加非空的纯文本文件";
    bytes += new TextEncoder().encode(text).length;
  }
  if (bytes > maxAttachmentBytes)
    return "每条消息的文本附件合计不能超过 512 KB";
  return "";
}
