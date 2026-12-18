import { EditorView } from "@codemirror/view";
import { useEffect, useMemo, useState } from "react";
import {
  blogHeadings,
  headingSelection,
  selectedHeading,
} from "./blogHeadings";

export default function BlogOutline({
  form,
  markdown,
}: {
  form: HTMLFormElement;
  markdown: string;
}) {
  const headings = useMemo(() => blogHeadings(markdown), [markdown]);
  const [selection, setSelection] = useState<ReturnType<
    typeof headingSelection
  > | null>(null);
  const active = selectedHeading(headings, selection);
  useEffect(() => {
    if (selection && !active) setSelection(null);
  }, [selection, active]);
  if (!headings.length) return null;
  const base = Math.min(...headings.map((h) => h.level));

  function jump(item: (typeof headings)[number]) {
    const { index, from } = item;
    setSelection(headingSelection(headings, item));
    const source = form.querySelector<HTMLElement>(
      ".diary-markdown-source:not([hidden]) .cm-editor",
    );
    if (source) {
      const view = EditorView.findFromDOM(source);
      view?.dispatch({
        selection: { anchor: from },
        effects: EditorView.scrollIntoView(from, { y: "start", yMargin: 20 }),
      });
      return;
    }
    const heading = form.querySelectorAll(
      ".ProseMirror > :is(h1,h2,h3,h4,h5,h6)",
    )[index];
    heading?.scrollIntoView({ block: "start" });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      heading?.animate(
        [
          { backgroundColor: "var(--surface-muted)" },
          { backgroundColor: "transparent" },
        ],
        1000,
      );
  }

  return (
    <nav aria-label="文章目录" className="blog-outline">
      {headings.map((h) => (
        <button
          key={h.index}
          type="button"
          title={h.label}
          aria-current={active === h ? "location" : undefined}
          style={{ paddingInlineStart: 10 + (h.level - base) * 12 }}
          onClick={() => jump(h)}
        >
          {h.label}
        </button>
      ))}
    </nav>
  );
}
