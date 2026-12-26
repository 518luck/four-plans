const chapters = import.meta.glob<string>(
  "../../cloudflare/skills/four-plans-doc/references/*.md",
  { eager: true, query: "?raw", import: "default" },
);

export const productManual = Object.entries(chapters)
  .map(([file, markdown]) => ({
    path: file.slice(file.lastIndexOf("references/")),
    title: markdown.split("\n", 1)[0].replace(/^# /, "").trim(),
    markdown,
  }))
  .sort(
    (a, b) =>
      Number(b.path === "references/index.md") -
      Number(a.path === "references/index.md"),
  );
