import { Hono } from "hono";
import type { ApiEnv } from "../http";
import {
  loadSpeechBinding,
  saveSpeechBinding,
  synthesizeSpeech,
} from "../speech";
import { input, cookieToken } from "../auth";
import { loadMascotSettings, saveMascotSettings } from "../assistant";
import { loadPerception, savePerception } from "../perception";
import { applyTextModel } from "../defaultModels";
import { generateSmallTalk } from "../mascotSmallTalk";
import { decideProposal } from "../planProposal";
import { loadMascotConversation } from "../mascotConversation";

export const assistantRoutes = new Hono<ApiEnv>();

assistantRoutes.get("/perception", async (c) =>
  c.json({ scopes: await loadPerception(c.var.db) }),
);

assistantRoutes.put("/perception", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["scope", "items"], 64 * 1024);
  return c.json({ scopes: await savePerception(db, body, stamp) });
});

assistantRoutes.get("/settings", async (c) =>
  c.json(await loadMascotSettings(c.var.db)),
);

assistantRoutes.put("/settings", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(
    c.req.raw,
    [
      "providerId",
      "featureModels",
      "model",
      "mascotPersona",
      "personality",
      "personalityOverrides",
      "personalDiaryAccess",
      "mascotMemory",
      "careEnabled",
      "careDiary",
      "carePersonalDiary",
      "careIntervalDays",
      "careTopics",
    ],
    256 * 1024,
  );
  return c.json(await saveMascotSettings(db, body, stamp));
});

assistantRoutes.put("/default-models", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["providerId", "model", "targets"]);
  return c.json(await applyTextModel(db, body, stamp));
});

assistantRoutes.get("/conversation", async (c) => {
  const { db, now } = c.var;
  return c.json(await loadMascotConversation(db, now));
});

assistantRoutes.post("/small-talk", async (c) => {
  const { db, now } = c.var;
  const request = c.req.raw;
  const body = await input(request, ["scene", "recent", "preview"], 64 * 1024);
  return c.json(
    await generateSmallTalk(
      db,
      body,
      cookieToken(request),
      now,
      request.signal,
    ),
  );
});

assistantRoutes.post("/proposals/:id{[a-f0-9]{24}|[a-f0-9]{32}}", async (c) => {
  const { db, now } = c.var;
  const { decision } = await input(c.req.raw, ["decision"]);
  return c.json(await decideProposal(db, c.req.param("id"), decision, now));
});

assistantRoutes.get("/speech/settings", async (c) =>
  c.json(await loadSpeechBinding(c.var.db)),
);

assistantRoutes.put("/speech/settings", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["providerId", "model", "voice"]);
  return c.json(await saveSpeechBinding(db, body, stamp));
});

assistantRoutes.post("/speech", async (c) => {
  const request = c.req.raw;
  const body = await input(request, ["text", "preview"], 32 * 1024);
  return synthesizeSpeech(c.var.db, body, request.signal);
});
