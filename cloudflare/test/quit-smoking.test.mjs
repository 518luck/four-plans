import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

test("quit smoking profile, craving log, relapse reset, deletion and export", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", "/api/quit")).status, 401);

  await f.setup();

  let r = await f.send("GET", "/api/quit");
  assert.equal(r.status, 200);
  let state = await r.json();
  assert.equal(state.profile, null);
  assert.equal(state.events.length, 0);
  assert.equal(state.cravingCount, 0);
  assert.equal(state.relapseCount, 0);

  // Recording an event before configuring a profile is rejected.
  r = await f.send("POST", "/api/quit/events", {
    kind: "craving",
    triggerTag: "压力焦虑",
    notes: "",
  });
  assert.equal(r.status, 400);

  // Reject future start time and invalid cigarette counts.
  r = await f.send("PUT", "/api/quit/profile", {
    startedAt: "2026-10-14T00:00:00Z",
    cigarettesPerDay: 15,
    pricePerPack: 20,
    cigarettesPerPack: 20,
  });
  assert.equal(r.status, 400);

  r = await f.send("PUT", "/api/quit/profile", {
    startedAt: "2026-10-12T01:00:00Z",
    cigarettesPerDay: 20,
    pricePerPack: 25.5,
    cigarettesPerPack: 20,
  });
  assert.equal(r.status, 200, await r.clone().text());
  state = await r.json();
  assert.equal(state.profile.startedAt, "2026-10-12T01:00:00.000Z");
  assert.equal(state.profile.cigarettesPerDay, 20);
  assert.equal(state.profile.pricePerPack, 25.5);

  // Record a craving resistance event (24h elapsed at 2026-10-13T01:00:00Z).
  r = await f.send("POST", "/api/quit/events", {
    kind: "craving",
    triggerTag: "饭后习惯",
    notes: "喝了一杯冰水忍住了",
  });
  assert.equal(r.status, 201, await r.clone().text());
  state = await r.json();
  assert.equal(state.cravingCount, 1);
  assert.equal(state.relapseCount, 0);
  assert.equal(state.events[0].streakSeconds, 86400);
  assert.equal(state.triggerStats[0].tag, "饭后习惯");
  assert.equal(state.triggerStats[0].cravingCount, 1);

  // Relapse cannot occur before current cycle start.
  r = await f.send("POST", "/api/quit/events", {
    kind: "relapse",
    triggerTag: "压力焦虑",
    occurredAt: "2026-10-11T00:00:00Z",
  });
  assert.equal(r.status, 400);

  // Advance clock by 2 days -> total 3 days (259200s) elapsed before relapse.
  await f.now("2026-10-15T01:00:00Z");
  r = await f.send("POST", "/api/quit/events", {
    kind: "relapse",
    triggerTag: "压力焦虑",
    notes: "加班熬夜没忍住",
  });
  assert.equal(r.status, 201, await r.clone().text());
  state = await r.json();
  assert.equal(state.relapseCount, 1);
  assert.equal(state.profile.startedAt, "2026-10-15T01:00:00.000Z");
  assert.equal(
    state.profile.initialStartedAt,
    "2026-10-12T01:00:00.000Z",
  );
  assert.equal(state.profile.longestStreakSeconds, 259200);
  assert.equal(state.events[0].kind, "relapse");
  assert.equal(state.events[0].streakSeconds, 259200);

  // A shorter second relapse preserves the longer historical streak.
  await f.now("2026-10-15T07:00:00Z");
  r = await f.send("POST", "/api/quit/events", {
    kind: "relapse",
    triggerTag: "压力焦虑",
  });
  assert.equal(r.status, 201);
  state = await r.json();
  assert.equal(state.relapseCount, 2);
  assert.equal(state.profile.longestStreakSeconds, 259200);

  // Delete an event and verify missing id returns 404.
  const targetId = state.events[0].id;
  r = await f.send("DELETE", `/api/quit/events/${targetId}`);
  assert.equal(r.status, 200);
  state = await r.json();
  assert.equal(state.events.length, 2);

  r = await f.send("DELETE", `/api/quit/events/${targetId}`);
  assert.equal(r.status, 404);

  // Export includes quit data.
  r = await f.send("GET", "/api/export");
  assert.equal(r.status, 200);
  const exported = await r.json();
  assert.equal(exported.quit.profile.cigarettesPerDay, 20);
  assert.equal(exported.quit.events.length, 2);

  // Reset clears profile and all quit events.
  r = await f.send("DELETE", "/api/quit");
  assert.equal(r.status, 200);
  state = await r.json();
  assert.equal(state.profile, null);
  assert.equal(state.events.length, 0);
  assert.equal(state.cravingCount, 0);
  assert.equal(state.relapseCount, 0);
  assert.equal(state.triggerStats.length, 0);
});
