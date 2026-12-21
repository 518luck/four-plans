import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { resolve } from "node:path";
test("DockKit 按会话保存分栏、浮窗和选中标签，支持撤销与恢复", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const saved = new Map();
  globalThis.localStorage = {
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  };
  t.after(() => {
    delete globalThis.localStorage;
  });
  const { createDock, visibleSummary } = await vite.ssrLoadModule(
    "/src/chatDock/dock.ts",
  );
  const dock = createDock("one");
  const layout = () => dock.store.getSnapshot().bySession.one.layout;
  assert.equal(layout().expanded, false);
  assert.equal(visibleSummary(layout()), undefined);
  dock.summary();
  const guide = visibleSummary(layout()).activeTabId;
  const tab = dock.open(
    "artifact",
    "测试.docx",
    "/api/chat/artifacts/abc/test.docx",
  );
  assert.equal(layout().expanded, true);
  assert.equal(
    dock.open("artifact", "测试.docx", "/api/chat/artifacts/abc/test.docx"),
    tab,
  );
  assert.equal(Object.keys(layout().tabs).length, 2);
  assert.equal(visibleSummary(layout()), undefined);
  dock.summary();
  assert.equal(visibleSummary(layout()).activeTabId, guide);
  assert.equal(Object.keys(layout().tabs).length, 2);
  dock.intents.floatTab(guide);
  dock.collapse();
  assert.equal(visibleSummary(layout()).host, "float");
  dock.summary();
  assert.equal(visibleSummary(layout()).host, "dock");
  assert.equal(layout().floats.length, 0);
  assert.equal(Object.keys(layout().tabs).length, 2);
  dock.intents.focusTab(tab);
  dock.intents.splitPane(layout().activePaneId);
  assert.equal(layout().nodes[layout().rootId].kind, "split");
  dock.intents.floatTab(tab);
  assert.equal(layout().floats.length, 1);
  dock.intents.unfloatPane(layout().floats[0]);
  dock.undo();
  assert.equal(layout().floats.length, 1);
  dock.redo();
  assert.equal(layout().floats.length, 0);
  assert.deepEqual(
    createDock("one").store.getSnapshot().bySession.one.layout,
    JSON.parse(JSON.stringify(layout())),
  );
  assert.equal(
    createDock("two").store.getSnapshot().bySession.two.layout.expanded,
    false,
  );
  dock.intents.closeTab(tab);
  assert.equal(layout().tabs[tab], undefined);
  dock.collapse();
  assert.equal(
    createDock("one").store.getSnapshot().bySession.one.layout.expanded,
    false,
  );
});
