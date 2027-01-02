import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { Download } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type {
  AiChatSkillSummary,
  AiChatSkillPreview,
  SkillFile,
} from "../../shared/contracts";
import {
  ApiError,
  importAiChatSkill,
  previewSkill,
  type SkillPreviewTarget,
} from "./api";
import Modal from "./Modal";
import { decodeContent, isScript } from "./skillFiles";
import SelectField from "./SelectField";

function fileText(file: SkillFile) {
  const content = decodeContent(file.base64);
  return typeof content === "string"
    ? content || "（空文件）"
    : `二进制文件 · ${content.length.toLocaleString("zh-CN")} 字节，下载技能包后可查看。`;
}

function PackageContents({ preview }: { preview: AiChatSkillPreview }) {
  const [path, setPath] = useState("SKILL.md");
  const file = preview.files.find((item) => item.path === path);
  const hasScripts = preview.files.some(({ path }) => isScript(path));
  const count = preview.files.length + 1;
  return (
    <>
      {preview.directory && preview.directory !== preview.name && (
        <p className="ai-chat-catalog-message">
          原目录「{preview.directory}」与技能名不同，导入后使用「{preview.name}
          」。
        </p>
      )}
      {(preview.metadata?.author || preview.metadata?.version) && (
        <p className="ai-chat-catalog-message">
          {[preview.metadata.author, preview.metadata.version]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {preview.license && (
        <p className="ai-chat-catalog-message">许可 · {preview.license}</p>
      )}
      {preview.compatibility && (
        <p className="ai-chat-catalog-message">
          运行要求 · {preview.compatibility}
        </p>
      )}
      {preview.allowedTools && (
        <p className="ai-chat-catalog-message">
          声明的工具 · {preview.allowedTools}（不会自动授权）
        </p>
      )}
      {hasScripts && (
        <Alert className="mt-3">
          <AlertDescription>
            启用沙盒的普通聊天可离线运行包内的 Python 和 Bash
            脚本。未启用沙盒时只能读取脚本。请先检查脚本内容，只启用可信技能。
          </AlertDescription>
        </Alert>
      )}
      <div className="mt-4 flex items-center gap-3">
        <span className="ai-chat-catalog-message shrink-0">
          共 {count} 个文件
        </span>
        <SelectField
          aria-label="技能文件"
          size="sm"
          value={path}
          onValueChange={setPath}
          items={["SKILL.md", ...preview.files.map((f) => f.path)].map(
            (value) => ({ value, label: value }),
          )}
        />
      </div>
      <pre key={path} aria-label={`${path} 原文`} tabIndex={0}>
        {file ? fileText(file) : preview.markdown}
      </pre>
      <p className="ai-chat-catalog-message">
        请核对来源和指令。启用后，助手可按需读取包内文本并发送给当前模型。
      </p>
    </>
  );
}

export default function SkillPreview({
  target,
  sourceLabel,
  skills,
  onClose,
  onUnauthorized,
  onImported,
}: {
  target: SkillPreviewTarget;
  sourceLabel?: ReactNode;
  skills: AiChatSkillSummary[];
  onClose: () => void;
  onUnauthorized: () => void;
  onImported: (saved: AiChatSkillSummary) => void;
}) {
  const [preview, setPreview] = useState<AiChatSkillPreview | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = skills.find((skill) => skill.name === preview?.name);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void previewSkill(target, signal).then(
      (result) => {
        if (!signal.aborted) setPreview(result);
      },
      (error: Error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setError(error.message);
      },
    );
    return () => controller.abort();
  }, [target, onUnauthorized]);

  async function importPreview() {
    if (!preview || saving) return;
    setSaving(true);
    try {
      onImported(await importAiChatSkill(preview));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else
        toast.add({
          type: "error",
          title: (error as Error).message,
          timeout: 6500,
        });
      setSaving(false);
    }
  }

  return (
    <Modal
      title="预览技能"
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="skill-discovery">
        {preview && <h3>{preview.name}</h3>}
        {sourceLabel}
        {preview ? (
          <>
            <PackageContents preview={preview} />
            {existing && (
              <Alert>
                <AlertDescription>
                  将覆盖同名技能「{existing.name}」的全部文件，保留
                  {existing.enabled ? "启用" : "停用"}状态。
                </AlertDescription>
              </Alert>
            )}
          </>
        ) : (
          !error && (
            <p className="skill-loading" role="status">
              <Spinner />
              正在读取技能包…
            </p>
          )
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
      <footer className="modal-footer">
        <Button
          variant="outline"
          size="sm"
          type="button"
          data-autofocus
          disabled={saving}
          onClick={onClose}
        >
          返回列表
        </Button>
        <Button
          size="sm"
          type="button"
          disabled={!preview || saving}
          onClick={() => void importPreview()}
        >
          {saving ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Download data-icon="inline-start" />
          )}
          {saving ? "正在导入…" : existing ? "确认覆盖" : "导入并启用"}
        </Button>
      </footer>
    </Modal>
  );
}
