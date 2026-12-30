import { useState } from "react";
import { Archive, Download } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ApiError, request } from "../api";
import { item } from "./client";
import type {
  ChatHostArtifact,
  ChatHostArtifactArchive,
} from "../../../shared/chatHostArtifacts";

export function Archives({
  label,
  artifact,
  disabled,
  onRestore,
}: {
  label: string;
  artifact: ChatHostArtifact;
  disabled: boolean;
  onRestore: (copy: ChatHostArtifact) => void;
}) {
  const [archives, setArchives] = useState<ChatHostArtifactArchive[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = item(artifact.sessionId, artifact.artifactId);
  const path = (name: string) => base + "/archives/" + encodeURIComponent(name);
  async function run(action: "list" | "save" | "restore", name = "") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "list")
        setArchives(
          (
            await request<{ archives: ChatHostArtifactArchive[] }>(
              base + "/archives",
            )
          ).archives,
        );
      if (action === "save") {
        const { archive } = await request<{ archive: ChatHostArtifactArchive }>(
          base + "/archive",
          { method: "POST" },
        );
        setArchives((prev) => [archive, ...prev]);
      }
      if (action === "restore") {
        const { artifact: copy } = await request<{
          artifact: ChatHostArtifact;
        }>(path(name) + "/restore", { method: "POST" });
        onRestore(copy);
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "归档操作失败，请重试",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) void run("list");
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        aria-label={"管理归档：" + label}
        title="管理归档"
        className="rounded-md p-2 text-muted-foreground hover:bg-muted"
      >
        <Archive size={16} />
      </PopoverTrigger>
      <PopoverContent align="end" className="gap-2">
        <PopoverTitle>作品归档</PopoverTitle>
        <p className="text-xs text-muted-foreground">
          归档已保存的内容。恢复时会在当前会话中新建一份副本。
        </p>
        <Button
          size="sm"
          disabled={disabled || busy}
          onClick={() => void run("save")}
        >
          {busy ? "处理中…" : "创建归档"}
        </Button>
        {error && (
          <div role="alert" className="text-xs text-destructive">
            {error}
          </div>
        )}
        <div className="max-h-56 overflow-auto">
          {archives.map((row) => (
            <div
              className="flex items-center justify-between gap-1 text-xs"
              key={row.name}
            >
              <a
                className="inline-flex items-center gap-1 hover:underline"
                download
                href={path(row.name)}
                title="下载归档"
              >
                <Download size={13} />
                {new Date(row.uploaded).toLocaleString("zh-CN", {
                  hour12: false,
                })}
              </a>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || busy}
                onClick={() => void run("restore", row.name)}
              >
                恢复副本
              </Button>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
