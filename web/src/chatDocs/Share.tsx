import { original, contentCss, toHtml } from "@open-agent-artifacts/markdown";
import { getOadSchema } from "@open-agent-artifacts/editor/schema";
import { yXmlFragmentToProseMirrorRootNode } from "y-prosemirror";
import type { JSONContent } from "@tiptap/core";
import type * as Y from "yjs";
import { Copy, Download, Printer, Share2, Upload } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { toMarkdown } from "./markdown";
import { request } from "../api";

export function pages(doc: Y.Doc) {
  return [
    ...new Map([
      ["default", "Tab 1"],
      ...doc.getMap<string>("pages").entries(),
    ] as [string, string][]),
  ];
}

// Keep the file reader independent of the active editor. OAA's original()
// omits pending edits, and only public text is exported (never the comment map).
export function exportContent(doc: Y.Doc) {
  const schema = getOadSchema();
  const content: JSONContent[] = [];
  function heading(text: string, level: number) {
    if (text)
      content.push({
        type: "heading",
        attrs: { level },
        content: [{ type: "text", text }],
      });
  }
  heading(doc.getText("title").toString(), 1);
  const all = pages(doc);
  for (const [field, name] of all) {
    if (all.length > 1) heading(name, 2);
    const body = yXmlFragmentToProseMirrorRootNode(
      doc.getXmlFragment(field),
      schema,
    );
    content.push(...(body.toJSON().content ?? []));
  }
  return JSON.parse(
    original(JSON.stringify({ type: "doc", content })),
  ) as JSONContent;
}

// Embed uploaded images only. Do not send credentials to external media hosts.
const uploaded =
  /^\/api\/chat\/sessions\/[a-f0-9]{24}\/docs\/[a-f0-9]{24}\/images\/[a-f0-9]{16}$/;
async function imageData(src: string) {
  const blob = await request<Blob>(src, {}, (response) => response.blob());
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function embedMarkdown(node: JSONContent) {
  if (node.type === "image" && node.attrs && uploaded.test(node.attrs.src)) {
    node.attrs.src = await imageData(node.attrs.src);
  }
  if (node.content) await Promise.all(node.content.map(embedMarkdown));
}

export async function exportFile(
  doc: Y.Doc,
  ext: "md" | "txt" | "html" | "docx",
) {
  const name = doc.getText("title").toString() || "未命名";
  const body = exportContent(doc);
  if (ext === "docx") {
    const { default: markdownDocx, Packer } = await import("markdown-docx");
    // OAA serializes empty paragraphs as literal <br> blocks. Word expects spaces.
    for (const node of body.content ?? []) {
      if (node.type === "paragraph" && !node.content?.length)
        node.content = [{ type: "text", text: "\u00a0" }];
    }
    const word = await markdownDocx(toMarkdown(body), {
      theme: { imageDefaultSize: "auto" },
    });
    return new File([await Packer.toBlob(word)], name + ".docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }
  let text: string;
  if (ext === "txt") {
    const node = getOadSchema().nodeFromJSON(body);
    text = node.textBetween(0, node.content.size, "\n");
  } else if (ext === "md") {
    await embedMarkdown(body);
    text = toMarkdown(body);
  } else {
    const template = document.createElement("template");
    template.innerHTML = toHtml(body);
    for (const img of template.content.querySelectorAll("img")) {
      const src = img.getAttribute("src");
      if (src && uploaded.test(src)) img.src = await imageData(src);
      img.removeAttribute("loading");
    }
    text =
      '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
      contentCss() +
      "body{max-width:800px;margin:40px auto;padding:0 20px}</style><body>" +
      template.innerHTML +
      "</body></html>";
  }
  return new File([text], name + "." + ext, {
    type: "text/" + { md: "markdown", txt: "plain", html: "html" }[ext],
  });
}

function download(blob: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = blob.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function print(file: File) {
  const frame = document.createElement("iframe");
  frame.title = "打印文档";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  const href = URL.createObjectURL(file);
  frame.onload = () => {
    const win = frame.contentWindow!;
    win.onafterprint = () => {
      frame.remove();
      URL.revokeObjectURL(href);
    };
    win.print();
  };
  frame.src = href;
  document.body.append(frame);
}

export default function Share({
  ydoc,
  notify,
}: {
  ydoc: Y.Doc;
  notify: (s: string) => void;
}) {
  async function save(ext: "md" | "html" | "txt" | "pdf" | "docx") {
    try {
      if (ext === "pdf") print(await exportFile(ydoc, "html"));
      else download(await exportFile(ydoc, ext));
    } catch {
      notify("导出未完成，请确认图片可以加载后重试");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(toMarkdown(exportContent(ydoc)));
      notify("已复制为 Markdown");
    } catch {
      notify("无法写入剪贴板，请下载文档");
    }
  }
  async function share() {
    try {
      const data = { files: [await exportFile(ydoc, "md")] };
      if (navigator.canShare?.(data)) await navigator.share(data);
      else await navigator.share({ text: toMarkdown(exportContent(ydoc)) });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        notify("分享失败，请下载文档后分享");
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="doc-action">
        <Upload />
        分享
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          分享全部分页的正文，不含评论和待审建议。
        </p>
        {typeof navigator.share === "function" && (
          <DropdownMenuItem onClick={share}>
            <Share2 />
            系统分享
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={copy}>
          <Copy />
          复制 Markdown
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {(["docx", "md", "html", "txt"] as const).map((ext) => (
          <DropdownMenuItem key={ext} onClick={() => save(ext)}>
            <Download />
            下载{" "}
            {
              {
                docx: "Word (.docx)",
                md: "Markdown",
                html: "HTML",
                txt: "纯文本",
              }[ext]
            }
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onClick={() => save("pdf")}>
          <Printer />
          打印或另存为 PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
