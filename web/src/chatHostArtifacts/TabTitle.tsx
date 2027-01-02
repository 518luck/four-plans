import { useSyncExternalStore } from "react";
import { Ellipsis, Palette, Presentation, Table2 } from "lucide-react";
import type { ChatDock } from "../chatDock/dock";
import { DockTabLabel } from "../chatDock/TabLabel";
import type { TabProps } from "../chatPlugins/host";
import {
  CHAT_HOST_ARTIFACT_DEFAULT_TITLES,
  type ChatHostArtifactType,
  type ChatHostArtifact,
} from "../../../shared/chatHostArtifacts";

// An imported archive keeps the title of its source. Disambiguate copies
// consistently in the directory and tabs without renaming the Host files.
export function artifactLabel(
  item: ChatHostArtifact,
  items: readonly ChatHostArtifact[],
) {
  const title = item.title || CHAT_HOST_ARTIFACT_DEFAULT_TITLES[item.type];
  const copies = items.filter(
    (other) => other.type === item.type && other.title === item.title,
  );
  if (copies.length < 2) return title;
  copies.sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) ||
      a.artifactId.localeCompare(b.artifactId),
  );
  const index = copies.findIndex(
    (other) => other.artifactId === item.artifactId,
  );
  return index > 0 ? title + " (" + (index + 1) + ")" : title;
}

export function HostArtifactIcon({
  type,
  className = "size-4 shrink-0",
}: {
  type: ChatHostArtifactType;
  className?: string;
}) {
  if (type === "design") return <Palette className={className} />;
  if (type === "sheets") return <Table2 className={className} />;
  return <Presentation className={className} />;
}

const color: Record<ChatHostArtifactType, string> = {
  slides: "text-amber-500",
  design: "text-violet-400",
  sheets: "text-emerald-500",
};

export function HostArtifactTabTitle({
  tab,
  dock,
}: {
  tab: TabProps["tab"];
  dock: ChatDock;
}) {
  const artifacts = useSyncExternalStore(
    dock.artifactIndex.subscribe,
    dock.artifactIndex.getSnapshot,
  );
  const match = artifacts.find(
    (artifact) => artifact.artifactId === tab.contentId,
  );
  const type = match?.type ?? (tab.kind as ChatHostArtifactType);
  const title = match ? artifactLabel(match, artifacts) : tab.title;
  return (
    <DockTabLabel
      title={title}
      icon={
        <HostArtifactIcon
          type={type}
          className={"size-4 shrink-0 " + color[type]}
        />
      }
      menu={
        <button
          type="button"
          aria-label="作品标签菜单"
          className="doc-tab-menu"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            event.currentTarget.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
              }),
            );
          }}
        >
          <Ellipsis size={16} />
        </button>
      }
    />
  );
}
