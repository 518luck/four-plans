// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { moveReviewPlans, purgeSelectedTrash } from "../src/api.ts";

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
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method, body }) => {
      calls.push([url, method, JSON.parse(body)]);
      return new Response(null, { status: 204 });
    },
  );

  await purgeSelectedTrash([task, checkIn, recurring]);
  await purgeSelectedTrash([checkIn]);

  assert.deepEqual(calls, [
    ["/api/trash/ordinary", "DELETE", { version: 3 }],
    ["/api/trash/recurring/goal", "DELETE", { version: 8 }],
    ["/api/trash/check-in", "DELETE", { version: 2 }],
  ]);
});

test("bulk trash deletion reports partial failure instead of claiming all plans were deleted", async (t) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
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

test("批量搁置和移回回收站保留版本号，部分失败时提示重试", async (t) => {
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method, body }) => {
      calls.push([url, method, JSON.parse(body)]);
      if (url.includes("goal") && method === "POST")
        return Response.json({ error: "已更改" }, { status: 409 });
      return new Response(null, { status: 204 });
    },
  );
  await assert.rejects(
    moveReviewPlans([task, recurring], true),
    /部分计划未能移动/,
  );
  await moveReviewPlans([task, recurring], false);
  assert.deepEqual(calls, [
    ["/api/tasks/ordinary/shelve", "POST", { version: 3 }],
    ["/api/recurring/goal/shelve", "POST", { version: 8 }],
    ["/api/tasks/ordinary", "DELETE", { version: 3 }],
    ["/api/recurring/goal/shelve", "DELETE", { version: 8 }],
  ]);
});
