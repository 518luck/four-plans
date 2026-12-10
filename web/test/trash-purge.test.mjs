import assert from "node:assert/strict";
import { test } from "node:test";
import { purgeSelectedTrash } from "../src/api.ts";

const task = {
  source: "task",
  plan: { id: "ordinary", version: 3 },
};
const recurring = {
  source: "recurring",
  plan: { id: "goal", version: 8 },
};
const checkIn = {
  source: "task",
  plan: { id: "check-in", version: 2, recurringId: "goal" },
};

test("bulk trash deletion uses trash-only endpoints and deletes covered check-ins once", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
    calls.push([url, method, JSON.parse(body)]);
    return new Response(null, { status: 204 });
  });

  await purgeSelectedTrash([task, checkIn, recurring]);
  await purgeSelectedTrash([checkIn]);

  assert.deepEqual(calls, [
    ["/api/trash/ordinary", "DELETE", { version: 3 }],
    ["/api/trash/recurring/goal", "DELETE", { version: 8 }],
    ["/api/trash/check-in", "DELETE", { version: 2 }],
  ]);
});

test("bulk trash deletion reports partial failure instead of claiming all plans were deleted", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === "/api/trash/recurring/goal") {
      return Response.json({ error: "计划版本已变更" }, { status: 409 });
    }
    return new Response(null, { status: 204 });
  });

  await assert.rejects(
    purgeSelectedTrash([task, recurring]),
    /部分计划未能删除/,
  );
  await assert.rejects(purgeSelectedTrash([recurring]), { status: 409 });
});
