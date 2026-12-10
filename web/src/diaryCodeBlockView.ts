import { CodeMirrorBlock } from "@milkdown/kit/component/code-block";
import { nodeViewCtx } from "@milkdown/kit/core";
import { codeBlockSchema } from "@milkdown/kit/preset/commonmark";
import { $view } from "@milkdown/kit/utils";

function previewLanguage(language: string) {
  const normalized = language.trim().toLowerCase();
  // Both math fences and dollar-delimited blocks can use Crepe's LaTeX preview.
  return normalized === "math" ? "latex" : normalized;
}

function hasVisualPreview(language: string) {
  const preview = previewLanguage(language);
  return preview === "latex" || preview === "mermaid";
}

export const diaryCodeBlockView = $view(codeBlockSchema.node, (ctx) => {
  const codeBlockView = ctx
    .get(nodeViewCtx)
    .find(([name]) => name === codeBlockSchema.node.id)?.[1];
  if (!codeBlockView) throw new Error("Crepe code block view is unavailable");

  return (...args) => {
    const block = codeBlockView(...args);
    if (!(block instanceof CodeMirrorBlock)) return block;

    const config = block.config;
    let previewRevision = 0;
    block.config = {
      ...config,
      previewOnlyByDefault:
        hasVisualPreview(block.language.value) || config.previewOnlyByDefault,
      renderPreview: (language, source, applyPreview) => {
        const revision = ++previewRevision;
        return config.renderPreview(
          previewLanguage(language),
          source,
          (preview) => {
            // A newer edit or a remount supersedes this async preview.
            if (revision === previewRevision) applyPreview(preview);
          },
        );
      },
      previewToggleButton: (previewOnly) => {
        if (!hasVisualPreview(block.language.value)) {
          return config.previewToggleButton(previewOnly);
        }
        return previewOnly ? "编辑源码" : "收起源码";
      },
    };
    return block;
  };
});
