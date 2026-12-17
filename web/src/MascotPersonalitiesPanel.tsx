import PageLoading from "./PageLoading";
import { useId, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import type { MascotChatSettings } from "../../shared/contracts";
import {
  defaultPersonality,
  personalities,
  personalityTuning,
  type MascotPersonalityId,
  type PersonalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import ConfirmDialog from "./ConfirmDialog";
import Modal from "./Modal";
import PersonalityFields from "./PersonalityFields";
import { personalityChoices } from "./personalityChoices";
import { applyPersonalityEdits, validTuning } from "./personalityEdits";
import type { MascotSettingsState } from "./useMascotSettings";

export default function MascotPersonalitiesPanel({
  search,
  config,
}: {
  search: string;
  config: MascotSettingsState;
}) {
  const headingId = useId();
  const [editing, setEditing] = useState<{
    id: MascotPersonalityId;
    tuning: PersonalityTuning | null;
  } | null>(null);
  const [resetAll, setResetAll] = useState(false);
  const [failed, setFailed] = useState<MascotPersonalityId | "all">();
  const [status, setStatus] = useState("");
  const { settings, settingsLoadError, saving, selectedPersonality } = config;
  const overrides = settings?.personalityOverrides;
  const hasChanges =
    selectedPersonality !== defaultPersonality ||
    Object.keys(overrides ?? {}).length > 0;
  const matches = personalityChoices(overrides).filter(
    ({ value, label, voice }) =>
      matchesCatalog(search, label, value, personalities[value].label, voice),
  );
  const draft = editing && (editing.tuning ?? personalityTuning(editing.id));
  const error = config.saveError?.field === "personalityCatalog" && (
    <FieldError className="w-full">{config.saveError.message}</FieldError>
  );

  async function save(changes: Partial<MascotChatSettings>, message: string) {
    setFailed(undefined);
    setStatus("");
    const saved = await config.save(changes, "personalityCatalog");
    setResetAll(false);
    if (!saved) {
      setFailed(resetAll ? "all" : (editing?.id ?? changes.personality));
      return;
    }
    setEditing(null);
    setStatus(message);
  }

  function closeEditor() {
    if (saving) return;
    setFailed(undefined);
    setEditing(null);
  }

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>性格</h1>
        <p>
          点击卡片编辑名称、图标、回复口吻和主动搭话规则。使用自定义角色时，回复口吻跟随角色。
        </p>
        <Button
          variant="outline"
          size="sm"
          type="button"
          disabled={!settings || saving || !hasChanges}
          onClick={() => setResetAll(true)}
        >
          <RotateCcw data-icon="inline-start" aria-hidden="true" />
          全部重置
        </Button>
      </header>
      <span role="status" className="sr-only">
        {status}
      </span>
      {failed === "all" && error}
      {settingsLoadError ? (
        <p className="ai-chat-catalog-error" role="alert">
          {settingsLoadError}{" "}
          <Button
            variant="ghost"
            type="button"
            size="sm"
            onClick={config.reload}
          >
            重试
          </Button>
        </p>
      ) : !settings ? (
        <PageLoading>正在加载性格…</PageLoading>
      ) : matches.length ? (
        <ul className="ai-chat-catalog" aria-label="系统性格">
          {matches.map(({ value, label, Icon, voice, proactive }) => (
            <ChatCatalogCard
              kind="System Prompt"
              key={value}
              trigger={
                <Button
                  variant="link"
                  type="button"
                  className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                  aria-label={`编辑性格：${label}`}
                  aria-haspopup="dialog"
                  title={`编辑「${label}」`}
                  disabled={saving}
                  onClick={() => {
                    setFailed(undefined);
                    setEditing({
                      id: value,
                      tuning: overrides?.[value]
                        ? personalityTuning(value, overrides)
                        : null,
                    });
                  }}
                />
              }
              icon={<Icon size={20} aria-hidden="true" />}
              title={
                <h2>
                  <span className="wrap-anywhere">{label}</span>
                  {!proactive && <Badge variant="secondary">不主动搭话</Badge>}
                  {overrides?.[value] && (
                    <Badge variant="outline">已修改</Badge>
                  )}
                </h2>
              }
              toggle={
                selectedPersonality === value ? (
                  <Badge>
                    <Check data-icon="inline-start" aria-hidden="true" />
                    已选中
                  </Badge>
                ) : (
                  <Button
                    className="relative"
                    variant="outline"
                    size="sm"
                    type="button"
                    aria-label={`使用性格：${label}`}
                    disabled={saving}
                    onClick={() =>
                      void save({ personality: value }, `已切换到「${label}」`)
                    }
                  >
                    使用
                  </Button>
                )
              }
            >
              <p>{voice}</p>
              {!editing && failed === value && error}
            </ChatCatalogCard>
          ))}
        </ul>
      ) : (
        <ChatCatalogNoResults />
      )}
      {editing && draft && (
        <Modal
          title={`编辑性格 · ${personalityTuning(editing.id, overrides).label}`}
          onClose={closeEditor}
          wide
        >
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (saving || !validTuning(draft)) return;
              void save(
                {
                  personalityOverrides: applyPersonalityEdits(overrides, {
                    [editing.id]: editing.tuning,
                  }),
                },
                `已保存「${draft.label.trim()}」`,
              );
            }}
          >
            <div inert={saving} className="sm:min-h-128">
              <PersonalityFields
                draft={draft}
                onChange={(changes) =>
                  setEditing({
                    id: editing.id,
                    tuning: { ...draft, ...changes },
                  })
                }
              />
            </div>
            <footer className="modal-footer">
              {failed === editing.id && error}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mr-auto"
                disabled={saving || !editing.tuning}
                onClick={() => {
                  setFailed(undefined);
                  setEditing({ id: editing.id, tuning: null });
                }}
              >
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                恢复默认
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={closeEditor}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving || !validTuning(draft)}
              >
                {saving ? "正在保存…" : "保存"}
              </Button>
            </footer>
          </form>
        </Modal>
      )}
      {resetAll && (
        <ConfirmDialog
          title="重置全部性格？"
          description={`将清除所有性格的自定义设置，并切换到系统默认的「${personalities[defaultPersonality].label}」。角色、模型和聊天记录会保留。`}
          action="全部重置"
          busy={saving}
          onCancel={() => setResetAll(false)}
          onConfirm={() =>
            save(
              { personality: defaultPersonality, personalityOverrides: {} },
              "已恢复系统默认性格",
            )
          }
        />
      )}
    </section>
  );
}
