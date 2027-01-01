import { test } from "vitest";
import assert from "node:assert/strict";
import { createDock, visibleSummary } from "../src/chatDock/dock.ts";

test("DockKit 按会话保存分栏、浮窗和选中标签，支持撤销与恢复", async (t) => {
  localStorage.clear();
  t.onTestFinished(() => localStorage.clear());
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
  const split = layout().nodes[layout().rootId];
  assert.equal(split.kind, "split");
  const seeded = split.children
    .map((id) => layout().nodes[id])
    .find((pane) =>
      pane.tabs.some((id) => layout().tabs[id].kind === "docs-home"),
    );
  assert.ok(seeded);
  assert.equal(layout().tabs[seeded.activeTabId].kind, "docs-home");
  assert.equal(
    Object.values(layout().tabs).filter((item) => item.kind === "guide").length,
    1,
  );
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
