export interface ChatImage {
  mimeType: "image/png" | "image/jpeg";
  data: string;
}

export interface ChatFile {
  name: string;
  text: string;
  images?: ChatImage[];
}

export interface ChatAttachment {
  path: string;
  name: string;
  lines: number;
  size: number;
  pages: number;
}

export const maxAttachmentBytes = 512 * 1024;
export const maxAttachments = 4;
export const maxPages = 40;
// Encoded size. Each image occupies its own D1 row.
export const maxImageLength = 1536 * 1024;
export const maxMediaLength = 6 * 1024 * 1024;
export const imageTypes = ".png,.jpg,.jpeg,.webp,.gif,.bmp";
export const tableTypes = ".xls,.xlsx,.csv,.tsv";
export const textFileTypes =
  ".txt,.md,.markdown,.mdx,.log,.json,.jsonl,.jsonc,.xml,.yaml,.yml,.toml,.ini,.conf,.cfg,.properties,.sql,.html,.htm,.css,.scss,.less,.js,.ts,.tsx,.jsx,.mjs,.cjs,.mts,.cts,.vue,.svelte,.py,.go,.java,.kt,.c,.cpp,.h,.hpp,.cs,.rb,.rs,.swift,.php,.sh,.bash,.zsh,.ps1,.lua,.dart,.r,.scala,.tex,.diff,.patch,.srt,.vtt,.svg";
export const fileTypes = [
  imageTypes,
  ".pdf,.docx",
  tableTypes,
  textFileTypes,
].join(",");

export function fileKind(name: string) {
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (imageTypes.split(",").includes(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  if (ext === ".docx") return "word";
  if (tableTypes.split(",").includes(ext)) return "table";
  if (textFileTypes.split(",").includes(ext)) return "text";
}

export function attachLongPaste(text: string) {
  return (
    text.trim() !== "" &&
    (Array.from(text).length >= 2000 || text.split(/\r\n?|\n/, 12).length >= 12)
  );
}

export function attachmentError(files: ChatFile[]) {
  if (files.length > maxAttachments) return "每条消息最多添加 4 个附件";
  let bytes = 0,
    media = 0,
    pages = 0;
  for (const { name, text, images = [] } of files) {
    const kind = fileKind(name);
    if (!name.trim() || name.length > 120 || /[\/\\\x00-\x1f]/.test(name))
      return "文件名无效或超过 120 字";
    if (!kind) return "请选择图片、PDF、DOCX、Excel、CSV 或文本文件";
    if (
      kind === "image"
        ? images.length !== 1 || text !== ""
        : kind === "pdf"
          ? !images.length
          : images.length > 0
    )
      return "附件内容与文件类型不匹配";
    if ((kind !== "image" && !text.trim()) || text.includes("\0"))
      return "附件没有可用文本或包含二进制内容";
    bytes += new TextEncoder().encode(text).length;
    pages += images.length;
    for (const image of images) {
      if (
        !image ||
        typeof image.data !== "string" ||
        !image.data ||
        image.data.length > maxImageLength ||
        (image.mimeType !== "image/png" && image.mimeType !== "image/jpeg")
      )
        return "附件图片无效或过大";
      media += image.data.length;
    }
  }
  if (bytes > maxAttachmentBytes)
    return "每条消息的附件文本合计不能超过 512 KB";
  if (media > maxMediaLength || pages > maxPages)
    return "每条消息最多 40 张图片或 PDF 页面，处理后合计不超过 6 MB";
  return "";
}
