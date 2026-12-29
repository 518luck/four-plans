import { errorFields, logger } from "../../shared/logger.ts";
import { markdown } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import {
  HighlightStyle,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorState, StateEffect } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { minimalSetup } from "codemirror";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { MAIN } from "./skillFiles";
import "./skill-source-editor.css";

const highlight = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.comment, tags.meta, tags.processingInstruction],
      color: "var(--muted)",
    },
    {
      tag: [
        tags.propertyName,
        tags.tagName,
        tags.attributeName,
        tags.function(tags.variableName),
      ],
      color: "light-dark(#205c9b, #9ecbff)",
    },
    {
      tag: [tags.keyword, tags.bool, tags.typeName],
      color: "light-dark(#7c3ca0, #d6b0f5)",
    },
    {
      tag: [tags.number, tags.monospace],
      color: "light-dark(#955124, #edbe87)",
    },
    {
      tag: [tags.string, tags.url, tags.link],
      color: "light-dark(#146956, #a2d7bf)",
    },
    { tag: tags.heading, color: "var(--accent)", fontWeight: "600" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
  ]),
);

export default function SkillSourceEditor({
  path,
  defaultValue,
  onChange,
}: {
  path: string;
  defaultValue: string;
  onChange?: (text: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const initial = useRef(defaultValue);
  const readOnly = !onChange;
  const publish = useEffectEvent((text: string) => onChange?.(text));

  useLayoutEffect(() => {
    const language = LanguageDescription.matchFilename(languages, path);
    const isMarkdown = language?.name === "Markdown";
    const view = new EditorView({
      parent: root.current!,
      doc: initial.current,
      extensions: [
        minimalSetup,
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlight,
        isMarkdown
          ? yamlFrontmatter({ content: markdown({ codeLanguages: languages }) })
          : [],
        EditorState.tabSize.of(2),
        EditorState.lineSeparator.of(
          initial.current.includes("\r\n") ? "\r\n" : "\n",
        ),
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({
          "aria-label": path + " 内容",
          ...(readOnly ? { "aria-readonly": "true", tabindex: "0" } : {}),
          autocapitalize: "off",
          spellcheck: "false",
        }),
        placeholder(
          readOnly
            ? "空文件"
            : path === MAIN
              ? "填写技能说明和指令"
              : "输入文件内容…",
        ),
        EditorView.updateListener.of(({ docChanged, state }) => {
          if (docChanged) publish(state.sliceDoc());
        }),
      ],
    });
    let active = true;
    if (language && !isMarkdown) {
      // A missing grammar must never prevent plain-text editing.
      void language.load().then(
        (support) => {
          if (active)
            view.dispatch({ effects: StateEffect.appendConfig.of(support) });
        },
        (error) => {
          if (active)
            logger.warn({
              event: "skill.grammar_load_failed",
              ...errorFields(error),
            });
        },
      );
    }
    return () => {
      active = false;
      view.destroy();
    };
  }, [path, readOnly]);

  return <div ref={root} className="skill-source-editor min-h-0 flex-1" />;
}
