import { useMemo } from "react";
import { taskMarkdownText } from "./taskMarkdown";

export default function TaskNotePreview({
  as: Element = "p",
  id,
  notes,
  className,
}: {
  as?: "p" | "span";
  id?: string;
  notes: string;
  className: string;
}) {
  const text = useMemo(() => taskMarkdownText(notes), [notes]);
  return text ? (
    <Element id={id} className={className}>
      {text}
    </Element>
  ) : null;
}
