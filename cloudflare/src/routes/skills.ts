import { Hono } from "hono";
import { type ApiEnv, requestMediaType } from "../http";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_ARCHIVE_MAX_BYTES,
} from "../../../shared/contracts";
import { input, readBoundedBytes } from "../auth";
import { downloadSkill, previewMarkdown, unpackSkill } from "../skillPackage";
import { discoverSkills, previewSkill } from "../skillMarket";
import {
  createAiChatSkill,
  getBuiltinSkillPackage,
  importAiChatSkill,
  getSkillPackage,
  listAiChatSkills,
  setAiChatSkillEnabled,
} from "../aiChatSkills";

const maxBytes = 6 * AI_CHAT_SKILL_FILE_MAX_BYTES + 128;

export const skillRoutes = new Hono<ApiEnv>();

skillRoutes.get("/", async (c) =>
  c.json({ skills: await listAiChatSkills(c.var.db) }),
);

skillRoutes.patch("/", async (c) => {
  const body = await input(c.req.raw, ["name", "enabled"]);
  return c.json(await setAiChatSkillEnabled(c.var.db, body));
});

skillRoutes.post("/", async (c) => {
  const body = await input(
    c.req.raw,
    ["name", "description", "instructions"],
    maxBytes,
  );
  return c.json(await createAiChatSkill(c.var.db, c.env.FILES, body), 201);
});

skillRoutes.put("/", async (c) => {
  const body = await input(
    c.req.raw,
    ["markdown", "files", "originalName"],
    maxBytes + 2 * SKILL_PACKAGE_MAX_BYTES,
  );
  return c.json(await importAiChatSkill(c.var.db, c.env.FILES, body));
});

skillRoutes.get("/discover", async (c) => {
  const query = new URL(c.req.url).searchParams;
  const result = await discoverSkills(query, c.req.raw.signal);
  return c.json(result, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
});

skillRoutes.get("/preview", async (c) => {
  const query = new URL(c.req.url).searchParams;
  return c.json(await previewSkill(query, c.req.raw.signal));
});

skillRoutes.post("/preview", async (c) => {
  const request = c.req.raw;
  const zip = requestMediaType(request) === "application/zip";
  const bytes = await readBoundedBytes(
    request,
    zip ? SKILL_ARCHIVE_MAX_BYTES : AI_CHAT_SKILL_FILE_MAX_BYTES,
  );
  return c.json(zip ? unpackSkill(bytes) : previewMarkdown(bytes));
});

skillRoutes.get("/builtin", (c) =>
  c.json(getBuiltinSkillPackage(c.req.query("name") ?? "")),
);

skillRoutes.get("/package", async (c) => {
  const query = new URL(c.req.url).searchParams;
  const skill = await getSkillPackage(
    c.var.db,
    c.env.FILES,
    query.get("name") ?? "",
  );
  return query.has("download") ? downloadSkill(skill) : c.json(skill);
});
