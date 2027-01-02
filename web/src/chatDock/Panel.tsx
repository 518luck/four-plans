import {
  DockLayout,
  dockPaneIds,
  topRightPaneId,
  type DockLabels,
  type TabRecord,
  type TabRenderer,
} from "@deepseek-ai/dsh-client-ui-dockkit/client";
import { canCloseTab } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/stores.ts";
import { ICON_SYMBOLS } from "@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx";
import { Maximize2, Minimize2, PanelRightClose } from "lucide-react";
import { DocTabTitle } from "../chatDocs/plugin";
import { HostArtifactTabTitle } from "../chatHostArtifacts/TabTitle";
import { isChatHostArtifactType } from "../../../shared/chatHostArtifacts";
import { keepsTabMounted, type ChatDock } from "./dock";
import { DockTabLabel } from "./TabLabel";
import type { ReactNode } from "react";
import "./dock.css";
const labels: DockLabels = {
  emptyPane: "空面板",
  splitPane: "拆分面板",
  splitPaneDisabled: "已达到面板上限",
  splitPaneNarrow: "面板空间不足",
  closeTab: "关闭标签页",
  addTab: "创作新内容",
  dockFloat: "停靠到右侧",
  closeFloat: "关闭浮窗",
  dropZone: {
    center: "移到此处",
    left: "左侧",
    right: "右侧",
    top: "上方",
    bottom: "下方",
  },
};
// Only the four static npm glyphs used by DockKit. The desktop theme normally
// provides this document sprite. Never accept user-supplied SVG here.
const symbols = (
  [
    "dsw-icon-panel-left-outline-regular",
    "dsw-icon-close-fill-regular",
    "dsw-icon-close-outline-regular",
    "dsw-icon-plus-outline-regular",
  ] as const
)
  .map((id) =>
    ICON_SYMBOLS[id]
      .replace("<svg ", '<symbol id="' + id + '" ')
      .replace("</svg>", "</symbol>"),
  )
  .join("");
export default function Panel({
  dock,
  renderTab,
  renderActions,
  editing,
  closing = false,
}: {
  dock: ChatDock;
  renderTab: TabRenderer;
  renderActions?: (tab: TabRecord) => ReactNode;
  editing: boolean;
  closing?: boolean;
}) {
  const { surface, intents } = dock;
  const { layout } = surface;
  const full = layout.mode === "fullscreen";
  const Icon = full ? Minimize2 : Maximize2;
  const chromePane = layout.nodes[topRightPaneId(layout)];
  const actionTab =
    chromePane?.kind === "pane" && chromePane.activeTabId
      ? layout.tabs[chromePane.activeTabId]
      : undefined;
  return (
    <aside
      className="chat-dock"
      aria-label="会话面板"
      aria-hidden={closing || undefined}
      data-full={full}
      data-open={layout.expanded}
      data-closing={closing || undefined}
      inert={closing}
    >
      <svg
        width="0"
        height="0"
        style={{ position: "absolute" }}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: symbols }}
      />
      <DockLayout
        state={layout}
        canSplit={!editing && dockPaneIds(layout).length < 2}
        canAddTab={(paneId) => {
          const pane = layout.nodes[paneId];
          return (
            pane?.kind !== "pane" ||
            !pane.activeTabId ||
            layout.tabs[pane.activeTabId]?.kind !== "docs"
          );
        }}
        dropZones="horizontal"
        minPaneFraction={0.2}
        canCloseTab={(id) => !editing && canCloseTab(surface, id)}
        intents={intents}
        labels={labels}
        renderTab={renderTab}
        renderTabTitle={(tab) =>
          tab.kind === "doc" ? (
            <DocTabTitle tab={tab} dock={dock} />
          ) : tab.kind === "docs" ? (
            <span className="dock-library-tab-title" />
          ) : isChatHostArtifactType(tab.kind) ? (
            <HostArtifactTabTitle tab={tab} dock={dock} />
          ) : (
            <DockTabLabel title={tab.title} />
          )
        }
        keepMounted={(tab) => keepsTabMounted(tab, editing)}
        renderTabMenuItems={(tab, dismiss) => (
          <>
            <button
              type="button"
              role="menuitem"
              className="dock-tab-menu-item"
              disabled={editing}
              onClick={() => {
                dismiss();
                intents.floatTab(tab.id);
              }}
            >
              移到浮窗
            </button>
            <button
              type="button"
              role="menuitem"
              className="dock-tab-menu-item"
              onClick={() => {
                dismiss();
                dock.undo();
              }}
              disabled={editing}
            >
              撤销布局
            </button>
            <button
              type="button"
              role="menuitem"
              className="dock-tab-menu-item"
              onClick={() => {
                dismiss();
                dock.redo();
              }}
              disabled={editing}
            >
              重做布局
            </button>
          </>
        )}
        chrome={
          <div className="chat-dock-actions">
            <div className="chat-dock-tab-actions" data-dock-tab-actions>
              {actionTab && renderActions?.(actionTab)}
            </div>
            <button
              data-dock-maximize
              aria-label={full ? "还原面板" : "放大面板"}
              onClick={() => dock.mode(!full)}
            >
              <Icon />
            </button>
            <button
              data-dock-collapse
              aria-label="收起面板"
              disabled={editing}
              onClick={dock.collapse}
            >
              <PanelRightClose />
            </button>
          </div>
        }
      />
    </aside>
  );
}
