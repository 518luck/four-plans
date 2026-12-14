import { useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, ChevronRight } from "lucide-react";
import Modal from "./Modal";
import { healthGroups, healthLabels } from "./health";
import { handbook, healthLibrary, type HealthTopic } from "./healthLibrary";
import { healthSections } from "./SidebarQuickRail";

function Chapter({ kind }: { kind: HealthTopic }) {
  const references = useRef<HTMLElement>(null);
  const { title, sections, sources, topics } = healthLibrary[kind];
  return (
    <article className="health-chapter" tabIndex={0}>
      <h2>{title}</h2>
      <button
        type="button"
        onClick={() => {
          references.current?.focus({ preventScroll: true });
          references.current?.scrollIntoView({ block: "start" });
        }}
      >
        查看官方原文与条目 <ArrowDown size={14} aria-hidden="true" />
      </button>
      {sections.map(([heading, paragraph]) => (
        <section key={heading}>
          <h3>{heading}</h3>
          <p>{paragraph}</p>
        </section>
      ))}
      <footer ref={references} tabIndex={-1}>
        <h3>官方原文</h3>
        {sources.map(([label, url]) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">
            {label}
            <ArrowUpRight aria-hidden="true" size={15} />
          </a>
        ))}
        <h3>国家卫健委 · 健康素养 66 条</h3>
        <a href={handbook} target="_blank" rel="noreferrer">
          《中国公民健康素养——基本知识与技能释义》（2024 年版 PDF）
          <ArrowUpRight aria-hidden="true" size={15} />
        </a>
        {topics.map(([number, page, subject]) => (
          <a
            key={number}
            href={handbook + "#page=" + page}
            target="_blank"
            rel="noreferrer"
          >
            <span>第 {number} 条</span>
            {subject}
            <span>第 {page} 页</span>
            <ArrowUpRight aria-hidden="true" size={15} />
          </a>
        ))}
      </footer>
    </article>
  );
}

export default function HealthReading() {
  const [selected, setSelected] = useState<HealthTopic>();
  return (
    <section className="health-education" aria-label="健康科普">
      <h2>健康科普</h2>
      <div>
        {healthSections.map(([, name, Icon]) => (
          <section key={name} data-group={name}>
            <h3>
              <Icon size={17} aria-hidden="true" />
              {name}
            </h3>
            {healthGroups[name].map((kind) => (
              <button
                type="button"
                key={kind}
                onClick={() => setSelected(kind)}
              >
                <strong>{healthLabels[kind]}</strong>
                <span>{healthLibrary[kind].title}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))}
          </section>
        ))}
      </div>
      {selected && (
        <Modal
          title={healthLabels[selected] + " · 健康科普"}
          wide
          onClose={() => setSelected(undefined)}
        >
          <Chapter kind={selected} />
        </Modal>
      )}
    </section>
  );
}
