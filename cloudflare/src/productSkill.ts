import { parseSkill } from "agents/skills";
import { messageTokens } from "./agent/context";
import markdown from "../skills/four-plans/SKILL.md";
import index from "../skills/four-plans/references/index.md";
import plans from "../skills/four-plans/references/plans.md";
import recurring from "../skills/four-plans/references/recurring.md";
import statistics from "../skills/four-plans/references/statistics.md";
import assistant from "../skills/four-plans/references/assistant.md";
import tools from "../skills/four-plans/references/tools.md";
import skills from "../skills/four-plans/references/skills.md";
import context from "../skills/four-plans/references/context.md";
import schedule from "../skills/four-plans/references/schedule.md";
import diary from "../skills/four-plans/references/diary.md";
import health from "../skills/four-plans/references/health.md";
import lifeMap from "../skills/four-plans/references/life-map.md";
import savings from "../skills/four-plans/references/savings.md";
import blog from "../skills/four-plans/references/blog.md";
import settings from "../skills/four-plans/references/settings.md";

const parsed = parseSkill(markdown);
if (!parsed.ok) throw parsed.error;
const { name, description, body } = parsed.value;
export const productSkill = { name, description };
export const productIndexTokens = messageTokens(JSON.stringify(body));

// Only the requested text is exposed to the model. No D1 row or executable
// sandbox package is created for the product manual.
const chapters = {
  index,
  plans,
  recurring,
  statistics,
  assistant,
  tools,
  skills,
  context,
  schedule,
  diary,
  health,
  "life-map": lifeMap,
  savings,
  blog,
  settings,
};
const references = Object.entries(chapters).map(
  ([topic, text]) => [`references/${topic}.md`, text] as const,
);
export const productFiles = new Map<string, string>([
  ["SKILL.md", body],
  ...references,
]);

export function productPackage() {
  const encoder = new TextEncoder();
  return {
    markdown,
    files: references.map(([path, text]) => ({
      path,
      base64: encoder.encode(text).toBase64(),
    })),
  };
}
