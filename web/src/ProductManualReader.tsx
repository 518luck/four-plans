import { useState } from "react";
import ChatMarkdown from "./ChatMarkdown";
import { productManual } from "./productManual";
import SelectField from "./SelectField";

export default function ProductManual() {
  const [index, setIndex] = useState(0);
  const topic = productManual[index];
  return (
    <div className="mt-2 grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2">
      <SelectField
        aria-label="产品手册主题"
        size="sm"
        className="max-w-sm"
        items={productManual.map(({ title }, value) => ({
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
