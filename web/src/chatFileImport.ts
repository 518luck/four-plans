import { errorFields, logger } from "../../shared/logger.ts";
import {
  fileKind,
  maxImageLength,
  maxMediaLength,
  maxPages,
  maxAttachmentBytes,
  type ChatFile,
  type ChatImage,
} from "../../shared/chatAttachments.mts";

function canvasFor(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function encode(canvas: HTMLCanvasElement, preferPng = false): ChatImage {
  if (preferPng) {
    const data = canvas.toDataURL("image/png").split(",")[1];
    if (data && data.length <= maxImageLength)
      return { mimeType: "image/png", data };
  }
  const ctx = canvas.getContext("2d")!;
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const quality of [0.86, 0.7, 0.5]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (data && data.length <= maxImageLength)
      return { mimeType: "image/jpeg", data };
  }
  throw new Error("图片过大，请缩小后重试");
}

async function importImage(file: File): Promise<ChatImage> {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
    const canvas = canvasFor(image.width * scale, image.height * scale);
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return encode(canvas, file.type !== "image/jpeg");
  } finally {
    image.close();
  }
}

async function importPdf(file: File): Promise<ChatFile> {
  const [pdf, { default: worker }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: "/pdfjs/cmaps/",
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > maxPages)
      throw new Error("PDF 超过 40 页，请拆分后添加");
    const images: ChatImage[] = [];
    const lines: string[] = [];
    let size = 0;
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const text = items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("")
        .trim();
      lines.push(
        `第 ${pageNumber} 页\n` +
          (text || "（本页没有文本层，请用 read 指定 page 查看）"),
      );
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(2, 1600 / Math.max(width, height)),
      });
      const canvas = canvasFor(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      const image = encode(canvas);
      size += image.data.length;
      if (size > maxMediaLength)
        throw new Error("PDF 页面图片超过 6 MB，请拆分后添加");
      images.push(image);
      page.cleanup();
      canvas.width = 0;
    }
    return { name: file.name, text: lines.join("\n\n"), images };
  } finally {
    await task.destroy();
  }
}

async function importTable(file: File) {
  const { read, utils } = await import("@e965/xlsx");
  const csv = /\.(csv|tsv)$/i.test(file.name);
  const book = read(csv ? await file.text() : await file.arrayBuffer(), {
    type: csv ? "string" : "array",
    raw: true,
    dense: true,
  });
  const parts: string[] = [];
  let length = 0;
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet["!ref"]) continue;
    const rows = sheet["!data"] ?? [];
    parts.push(`工作表：${name}`);
    for (const [r, row] of rows.entries()) {
      if (!row) continue;
      const cells: string[] = [];
      for (const [c, cell] of row.entries()) {
        if (!cell || (cell.v == null && !cell.f)) continue;
        const value = cell.v == null ? "=" + cell.f : utils.format_cell(cell);
        if (value)
          cells.push(
            utils.encode_col(c) +
              "=" +
              value.replaceAll("\t", "\\t").replace(/\r\n?|\n/g, "\\n"),
          );
      }
      if (!cells.length) continue;
      const line = `${r + 1}\t${cells.join("\t")}`;
      length += line.length;
      if (length > maxAttachmentBytes)
        throw new Error("表格内容超过 512 KB，请拆分后添加");
      parts.push(line);
    }
  }
  return parts.join("\n");
}

export async function importChatFile(file: File): Promise<ChatFile> {
  const draft = await extract(file);
  originals.set(draft, file);
  return draft;
}
// Draft replacement (including a text edit) deliberately drops this association.
// No File enters the JSON manifest, model context or browser storage.
export const originals = new WeakMap<ChatFile, File>();
async function extract(file: File): Promise<ChatFile> {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("单个原始文件不能超过 20 MB");
  const name = file.name;
  const kind = fileKind(name);
  if (kind === "text" && file.size > maxAttachmentBytes)
    throw new Error("文本文件不能超过 512 KB");
  if (!kind)
    throw new Error(
      "暂不支持该格式，请选择图片、PDF、DOCX、Excel、CSV 或文本文件",
    );
  try {
    if (kind === "image")
      return { name, text: "", images: [await importImage(file)] };
    if (kind === "pdf") return await importPdf(file);
    if (kind === "table") return { name, text: await importTable(file) };
    if (kind === "word") {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({
        arrayBuffer: await file.arrayBuffer(),
      });
      return { name, text: value.trim() };
    }
    return {
      name,
      text: new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
    };
  } catch (error) {
    if (error instanceof Error && /超过|图片过大/.test(error.message))
      throw error;
    logger.warn({
      event: "chat.file_import_failed",
      kind,
      ...errorFields(error, [name]),
    });
    throw new Error(
      kind === "text"
        ? "请使用 UTF-8 编码的文本文件"
        : `无法读取「${name}」，请检查文件格式或移除密码`,
      { cause: error },
    );
  }
}
