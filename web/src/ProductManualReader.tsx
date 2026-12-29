import { useState } from "react";
import ChatMarkdown from "./ChatMarkdown";
import type { SkillFiles } from "./skillFiles";
import SelectField from "./SelectField";

export default function ProductManual({ files }: { files: SkillFiles }) {
  const [index, setIndex] = useState(0);
  const chapters = [...files].flatMap(([path, markdown]) =>
    path.startsWith("references/") && typeof markdown === "string"
      ? [
          {
            path,
            markdown,
            title: markdown.split("\n", 1)[0].replace(/^# /, "").trim(),
          },
        ]
      : [],
  );
  const topic = chapters[index];
  if (!topic) return <p role="alert">没有可查阅的手册章节。</p>;
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2 p-4 sm:p-6">
      <SelectField
        aria-label="产品手册主题"
        size="sm"
        className="max-w-sm"
        items={chapters.map(({ title }, value) => ({
          label: title,
          value,
        }))}
        value={index}
        onValueChange={setIndex}
      />
      <article
        key={topic.path}
        aria-label={topic.title}
        tabIndex={0}
        className="min-w-0 overflow-auto rounded-md bg-card p-3 leading-relaxed text-foreground"
      >
        <ChatMarkdown text={topic.markdown} />
      </article>
    </div>
  );
}
