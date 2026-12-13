import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ArrowLeft, Download, ExternalLink, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AiChatSkillPreview,
  AiChatSkillSummary,
  ClawHubSkill,
} from "../../shared/contracts";
import {
  ApiError,
  discoverSkills,
  importAiChatSkill,
  previewSkill,
} from "./api";
import { ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";
import { useChatCatalog } from "./useChatCatalog";

function SkillSource({ owner, slug }: ClawHubSkill) {
  return (
    <a
      className="skill-source"
      href={`https://clawhub.ai/${owner}/skills/${slug}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      @{owner}/{slug} <ExternalLink aria-hidden="true" />
    </a>
  );
}

export default function SkillDiscovery({
  skills,
  onUnauthorized,
  onImported,
  onClose,
}: {
  skills: AiChatSkillSummary[];
  onUnauthorized: () => void;
  onImported: (skill: AiChatSkillSummary) => void;
  onClose: () => void;
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const load = useCallback(
    (signal: AbortSignal) => discoverSkills(query, signal),
    [query],
  );
  const { items, setItems, loadError, retry } = useChatCatalog(
    true,
    load,
    onUnauthorized,
  );
  const [selected, setSelected] = useState<ClawHubSkill | null>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<AiChatSkillPreview | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = skills.find((skill) => skill.name === preview?.name);

  useEffect(() => {
    if (!selected) {
      previewButton.current?.focus();
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void previewSkill(selected, signal).then(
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
  }, [selected, onUnauthorized]);

  function search(value: string) {
    setInput(value);
    setQuery(value.trim());
    setItems(null);
    retry();
  }

  async function importPreview() {
    if (!preview || saving) return;
    setSaving(true);
    setError("");
    try {
      onImported(await importAiChatSkill(preview.markdown));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setError((error as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={selected ? "预览技能" : "发现技能"}
      wide
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="skill-discovery" hidden={Boolean(selected)}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            search(input);
          }}
        >
          <FieldGroup>
            <Field orientation="horizontal">
              <Input
                type="search"
                data-autofocus
                aria-label="搜索 ClawHub 技能"
                placeholder="在 ClawHub 搜索技能"
                maxLength={100}
                value={input}
                onChange={(event) => setInput(event.target.value)}
              />
              <Button
                type="submit"
                disabled={!items && !loadError && query === input.trim()}
              >
                <Search data-icon="inline-start" aria-hidden="true" /> 搜索
              </Button>
            </Field>
          </FieldGroup>
        </form>
        <div className="skill-results-heading">
          <h3>{query ? `「${query}」的搜索结果` : "ClawHub 热门技能"}</h3>
          {query && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => search("")}
            >
              返回热门
            </Button>
          )}
        </div>
        <div className="skill-results" key={query}>
          {loadError ? (
            <Alert variant="destructive">
              <AlertDescription className="flex items-center justify-between gap-3">
                {loadError}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={retry}
                >
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ) : !items ? (
            <p className="skill-loading" role="status">
              <Spinner aria-hidden="true" /> 正在加载技能…
            </p>
          ) : items.length ? (
            <ul aria-label="在线技能">
              {items.map((skill) => (
                <li key={`${skill.owner}/${skill.slug}`}>
                  <div>
                    <h4 className="line-clamp-2" title={skill.displayName}>
                      {skill.displayName}
                    </h4>
                    <SkillSource {...skill} />
                    {skill.summary && <p>{skill.summary}</p>}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(event) => {
                      previewButton.current = event.currentTarget;
                      setSelected(skill);
                    }}
                    aria-label={`预览并导入 ${skill.owner}/${skill.slug}`}
                  >
                    预览并导入
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <ChatCatalogNoResults />
          )}
        </div>
      </div>
      {selected && (
        <>
          <div className="skill-discovery">
            <h3>{preview?.name ?? selected.slug}</h3>
            <SkillSource {...selected} />
            {preview ? (
              <>
                <pre aria-label="SKILL.md 原文" tabIndex={0}>
                  {preview.markdown}
                </pre>
                <p className="ai-chat-catalog-message">
                  仅导入 SKILL.md，不安装脚本或其他文件。请先核对来源和指令。
                </p>
                {existing && (
                  <Alert>
                    <AlertDescription>
                      将覆盖同名技能「{existing.name}」的内容，保留
                      {existing.enabled ? "启用" : "停用"}状态。
                    </AlertDescription>
                  </Alert>
                )}
              </>
            ) : (
              !error && (
                <p className="skill-loading" role="status">
                  <Spinner aria-hidden="true" /> 正在读取 SKILL.md…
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
              autoFocus
              disabled={saving}
              onClick={() => {
                setSelected(null);
                setPreview(null);
                setError("");
              }}
            >
              <ArrowLeft data-icon="inline-start" aria-hidden="true" /> 返回列表
            </Button>
            <Button
              size="sm"
              type="button"
              disabled={!preview || saving}
              onClick={() => void importPreview()}
            >
              {saving ? (
                <Spinner data-icon="inline-start" aria-hidden="true" />
              ) : (
                <Download data-icon="inline-start" aria-hidden="true" />
              )}
              {saving ? "正在导入…" : existing ? "确认覆盖" : "导入并启用"}
            </Button>
          </footer>
        </>
      )}
    </Modal>
  );
}
