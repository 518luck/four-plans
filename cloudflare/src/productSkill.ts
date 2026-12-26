import { parseSkill } from "agents/skills";
import { messageTokens } from "./agent/context";
import markdown from "../skills/four-plans-doc/SKILL.md";
import index from "../skills/four-plans-doc/references/index.md";
import plans from "../skills/four-plans-doc/references/plans.md";
import recurring from "../skills/four-plans-doc/references/recurring.md";
import statistics from "../skills/four-plans-doc/references/statistics.md";
import assistant from "../skills/four-plans-doc/references/assistant.md";
import tools from "../skills/four-plans-doc/references/tools.md";
import skills from "../skills/four-plans-doc/references/skills.md";
import context from "../skills/four-plans-doc/references/context.md";
import schedule from "../skills/four-plans-doc/references/schedule.md";
import diary from "../skills/four-plans-doc/references/diary.md";
import health from "../skills/four-plans-doc/references/health.md";
import lifeMap from "../skills/four-plans-doc/references/life-map.md";
import savings from "../skills/four-plans-doc/references/savings.md";
import blog from "../skills/four-plans-doc/references/blog.md";
import settings from "../skills/four-plans-doc/references/settings.md";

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
export const productFiles = new Map([
  ["SKILL.md", body],
  ...Object.entries(chapters).map(
    ([topic, text]) => [`references/${topic}.md`, text] as const,
  ),
]);
