// @vitest-environment node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { afterEach, test, vi } from "vitest";
import {
  clearQuitWarningCache,
  getInitialWarningBatch,
  prefetchNextWarningBatch,
  takePrefetchedWarningBatch,
} from "../src/quitWarningCache.ts";

afterEach(clearQuitWarningCache);

test("两个分类的首排都有站内缩略图，长缓存文件名随内容变化", async () => {
  const dir = new URL("../public/quit-thumbnails/", import.meta.url);
  const credits = await readFile(
    new URL("../quit-thumbnail-credits.txt", dir),
    "utf8",
  );
  const ids = new Set();
  for (const file of await readdir(dir)) {
    if (!file.endsWith(".avif")) continue;
    const [id] = file.split(".");
    const bytes = await readFile(new URL(file, dir));
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
    assert.equal(file, `${id}.${hash}.avif`);
    assert.ok(credits.includes(file), file);
    assert.ok(!ids.has(id), id);
    ids.add(id);
  }
  for (const mode of ["warning", "recovery"]) {
    const { items } = getInitialWarningBatch(mode);
    assert.equal(new Set(items.map((item) => item.id)).size, 4);
    for (const item of items) {
      assert.ok(ids.has(item.id), item.id);
      assert.match(item.imageUrl, /^\/api\/quit\/warning-image\?/);
    }
  }
});

test("首次打开与预取复用请求，只补齐后四张，不替换正在看的首排", async (t) => {
  const { items } = getInitialWarningBatch("warning");
  const ids = items.map((item) => item.id);
  const { promise, resolve } = Promise.withResolvers();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => promise);
  const first = prefetchNextWarningBatch("warning");
  const second = prefetchNextWarningBatch("warning");
  assert.equal(fetch.mock.calls.length, 1);
  const request = new URL(fetch.mock.calls[0][0], "https://local.test");
  assert.equal(request.searchParams.get("limit"), "4");
  assert.equal(request.searchParams.get("exclude"), ids.join(","));
  assert.deepEqual(getInitialWarningBatch("warning").items, items);
  const more = items.map((item, i) => ({ ...item, id: `wm-${i + 1}` }));
  resolve(Response.json({ mode: "warning", items: more, totalPoolSize: 47 }));
  await Promise.all([first, second]);
  const batch = takePrefetchedWarningBatch("warning");
  assert.deepEqual(batch.items, [...items, ...more]);
  assert.equal(batch.totalPoolSize, 47);
  assert.deepEqual(getInitialWarningBatch("warning"), batch);
  assert.equal(takePrefetchedWarningBatch("warning"), undefined);
  assert.equal(getInitialWarningBatch("recovery").isStarter, true);
});

test("图库不可用时继续展示首排，恢复后去重，下一轮仍能整批更新", async (t) => {
  const { items } = getInitialWarningBatch("recovery");
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ error: "upstream unavailable" }, { status: 502 }),
    );
  await assert.rejects(prefetchNextWarningBatch("recovery"), { status: 502 });
  assert.deepEqual(getInitialWarningBatch("recovery").items, items);
  const extra = { ...items[0], id: "wm-1" };
  fetch.mockImplementation(async () =>
    Response.json({ items: [items[0], extra], totalPoolSize: 5 }),
  );
  await prefetchNextWarningBatch("recovery");
  assert.deepEqual(takePrefetchedWarningBatch("recovery").items, [
    ...items,
    extra,
  ]);
  await prefetchNextWarningBatch("recovery");
  const next = new URL(fetch.mock.calls[2][0], "https://local.test");
  assert.equal(next.searchParams.get("limit"), "8");
  assert.deepEqual(takePrefetchedWarningBatch("recovery").items, [
    items[0],
    extra,
  ]);
});
