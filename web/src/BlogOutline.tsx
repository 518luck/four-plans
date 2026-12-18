import {
  ChevronRight,
  Eye,
  EyeOff,
  ListCollapse,
  ListTree,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { EditorView } from "@codemirror/view";
import { useEffect, useMemo, useState } from "react";
import {
  blogHeadings,
  headingSelection,
  selectedHeading,
  outlineRows,
} from "./blogHeadings";

export default function BlogOutline({
  form,
  markdown,
}: {
  form: HTMLFormElement;
  markdown: string;
}) {
  const reduced = useReducedMotion();
  const headings = useMemo(() => blogHeadings(markdown), [markdown]);
  const [selection, setSelection] = useState<ReturnType<
    typeof headingSelection
  > | null>(null);
  const active = selectedHeading(headings, selection);
  useEffect(() => {
    if (selection && !active) setSelection(null);
  }, [selection, active]);
  const rows = useMemo(() => outlineRows(headings), [headings]);
  const [hidden, setHidden] = useState(false);
  const [folded, setFolded] = useState(new Set<string>());
  const branches = rows.filter((row) => row.branch);
  const allFolded = branches.every((row) => folded.has(row.key));
  if (!headings.length) return null;

  function jump(item: (typeof headings)[number]) {
    const { index, from } = item;
    const behavior = reduced ? "instant" : "smooth";
    setSelection(headingSelection(headings, item));
    const source = form.querySelector<HTMLElement>(
      ".diary-markdown-source:not([hidden]) .cm-editor",
    );
    if (source) {
      const view = EditorView.findFromDOM(source);
      const scroller = form.closest(".main-content");
      if (!view || !scroller) return;
      view.dispatch({ selection: { anchor: from } });
      const top = view.documentTop + view.lineBlockAt(from).top;
      scroller.scrollBy({
        top: top - scroller.getBoundingClientRect().top - 20,
        behavior,
      });
      return;
    }
    const heading = form.querySelectorAll(
      ".ProseMirror > :is(h1,h2,h3,h4,h5,h6)",
    )[index];
    heading?.scrollIntoView({ block: "start", behavior });
    if (!reduced)
      heading?.animate(
        [
          { backgroundColor: "var(--surface-muted)" },
          { backgroundColor: "transparent" },
        ],
        { duration: 850, delay: 250 },
      );
  }

  return (
    <nav
      aria-label="文章大纲"
      className="blog-outline"
      data-hidden={hidden || undefined}
    >
      <div className="blog-outline-header">
        {!hidden && <strong>大纲</strong>}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title={hidden ? "显示大纲" : "隐藏大纲"}
          aria-label={hidden ? "显示大纲" : "隐藏大纲"}
          onClick={() => setHidden(!hidden)}
        >
          {hidden ? <EyeOff /> : <Eye />}
        </Button>
        {!hidden && branches.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title={allFolded ? "全部展开" : "全部折叠"}
            aria-label={allFolded ? "全部展开" : "全部折叠"}
            onClick={() =>
              setFolded(
                new Set(allFolded ? [] : branches.map((row) => row.key)),
              )
            }
          >
            {allFolded ? <ListTree /> : <ListCollapse />}
          </Button>
        )}
      </div>
      <div className="blog-outline-list" inert={hidden}>
        {rows.map(({ heading, key, ancestors, branch }) => {
          const collapsed = ancestors.some((id) => folded.has(id));
          const closed = folded.has(key);
          return (
            <div key={key} className="blog-outline-entry" inert={collapsed}>
              {!collapsed && active === heading && (
                <motion.span
                  aria-hidden="true"
                  className="blog-outline-marker"
                  layoutId={reduced ? undefined : "blog-outline-marker"}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                />
              )}
              <div
                className="blog-outline-row"
                style={{ paddingInlineStart: ancestors.length * 16 }}
              >
                {branch ? (
                  <button
                    type="button"
                    aria-label={(closed ? "展开" : "折叠") + heading.label}
                    aria-expanded={!closed}
                    onClick={() => {
                      const next = new Set(folded);
                      if (closed) next.delete(key);
                      else next.add(key);
                      setFolded(next);
                    }}
                  >
                    <ChevronRight
                      size={14}
                      className={closed ? "" : "rotate-90"}
                    />
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  title={heading.label}
                  aria-current={active === heading ? "location" : undefined}
                  onClick={() => jump(heading)}
                >
                  {heading.label}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
