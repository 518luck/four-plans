import { errorFields, logger } from "../../shared/logger.ts";
let nextDiagramId = 0;
let mermaidModule: Promise<typeof import("mermaid").default> | undefined;

function loadMermaid() {
  mermaidModule ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      htmlLabels: false,
    });
    return mermaid;
  });
  return mermaidModule;
}

function previewMessage(message: string) {
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.textContent = message;
  return status;
}

export function renderDiaryMermaidPreview(
  language: string,
  source: string,
  applyPreview: (preview: HTMLElement) => void,
) {
  if (language !== "mermaid") return null;
  if (!source.trim()) return previewMessage("请输入 Mermaid 图表源码。");

  const id = `diary-mermaid-${++nextDiagramId}`;

  let loaded = false;
  void loadMermaid()
    .then((mermaid) => {
      loaded = true;
      return mermaid.render(id, source);
    })
    .then(({ svg }) => {
      const image = document.createElement("img");
      image.className = "diary-mermaid-diagram";
      image.alt = "Mermaid 图表";
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      applyPreview(image);
    })
    .catch((error) => {
      if (!loaded)
        logger.warn({
          event: "diary.diagram_load_failed",
          ...errorFields(error),
        });
      else
        logger.debug({
          event: "diary.diagram_render_failed",
          ...errorFields(error, [source]),
        });
      applyPreview(previewMessage("无法渲染 Mermaid 图表。"));
    });

  return previewMessage("正在渲染 Mermaid 图表…");
}
