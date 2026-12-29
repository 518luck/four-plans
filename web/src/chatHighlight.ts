import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { createElement, type ReactNode } from "react";

export async function highlight(language: string, code: string) {
  const grammar =
    LanguageDescription.matchLanguageName(languages, language, false) ??
    LanguageDescription.matchFilename(languages, "." + language.toLowerCase());
  if (!grammar) return;
  const { language: mode } = await grammar.load();
  const tokens: ReactNode[] = [];
  highlightCode(
    code,
    mode.parser.parse(code),
    classHighlighter,
    (text, className) =>
      tokens.push(
        className
          ? createElement("span", { className, key: tokens.length }, text)
          : text,
      ),
    () => tokens.push("\n"),
  );
  return tokens;
}
