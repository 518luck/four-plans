import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import SelectField from "./SelectField";
import { Input } from "@/components/ui/input";
import { speechModels, voicesFor } from "../../shared/modelCatalog.mts";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Play, Square } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import type { LlmProviderConfig, SpeechBinding } from "../../shared/contracts";
import { isConfiguredProvider } from "./llmProviders";
import { speakMascot } from "./mascotSpeech";
import type { MascotAppearance } from "./useMascotAppearance";
import type { SpeechSettingsState } from "./useSpeechSettings";

export default function MascotSpeechPanel({
  speech,
  providers,
  providerError,
  onReloadProviders,
  appearance,
  onOpenProviders,
  initialProviderId,
}: {
  speech: SpeechSettingsState;
  providers: LlmProviderConfig[] | null;
  providerError: string;
  onReloadProviders: () => void;
  appearance: MascotAppearance;
  onOpenProviders: () => void;
  initialProviderId?: string;
}) {
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const saved = speech.binding;
  const choices =
    providers?.filter(
      (p) =>
        p.protocol === "openai" &&
        isConfiguredProvider(p) &&
        (speechModels(p).length > 0 || p.id === saved?.providerId),
    ) ?? [];
  const savedProvider = choices.find((p) => p.id === saved?.providerId);
  function modelsFor(provider?: LlmProviderConfig) {
    if (!provider) return [];
    const options = speechModels(provider);
    if (
      saved?.providerId === provider.id &&
      !options.some((m) => m.id === saved.model)
    )
      options.push({ id: saved.model, builtIn: false });
    return options;
  }
  function initialBinding(provider?: LlmProviderConfig) {
    const model = modelsFor(provider)[0]?.id ?? "";
    return {
      providerId: provider?.id ?? "",
      model,
      voice: voicesFor(model)[0]?.id ?? "",
    };
  }
  const [draft, setDraft] = useState<SpeechBinding | null>(() => {
    if (!initialProviderId) return null;
    if (saved?.providerId === initialProviderId) return saved;
    return initialBinding(choices.find((p) => p.id === initialProviderId));
  });
  const selected = choices.find((p) => p.id === draft?.providerId);
  const voices = voicesFor(draft?.model ?? "");
  const selectedVoice = voices.find(({ id }) => id === draft?.voice);
  const loading = saved === undefined || providers === null;
  const loadError = speech.loadError || providerError;
  const valid = Boolean(selected && draft?.model.trim() && draft.voice.trim());
  const summary =
    saved && savedProvider
      ? (voicesFor(saved.model).find(({ id }) => id === saved.voice)?.label ??
        saved.voice)
      : saved
        ? "原供应商不可用"
        : "未配置";
  const editLabel = saved ? "编辑声音" : "配置声音";

  function edit(next: SpeechBinding | null) {
    stop.current();
    setError("");
    setDraft(next);
  }

  async function save() {
    if (!draft || !valid || saving) return;
    stop.current();
    setSaving(true);
    setError("");
    try {
      await speech.save(draft);
      setDraft(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function preview(binding: SpeechBinding) {
    if (playing) return stop.current();
    setError("");
    setPlaying(true);
    stop.current = speakMascot(
      `你好，我是${appearance.name}。这是我的朗读声音。`,
      {
        preview: binding,
        onError: setError,
        onEnd: () => setPlaying(false),
      },
    );
  }

  const sample = draft ?? saved;
  const sampleLabel = playing ? "停止" : "试听";
  const sampleButton = sample && (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      title={sampleLabel}
      disabled={saving || (draft ? !valid : !savedProvider)}
      onClick={() => preview(sample)}
    >
      {playing ? (
        <Square data-icon="inline-start" />
      ) : (
        <Play data-icon="inline-start" />
      )}
      <span className={draft ? undefined : "max-[375px]:sr-only"}>
        {sampleLabel}
      </span>
    </Button>
  );

  return (
    <section aria-label="语音朗读" className="mascot-speech-section">
      <div className="flex items-center gap-3">
        <FieldLabel htmlFor="mascot-read-aloud" className="shrink-0">
          语音朗读
        </FieldLabel>
        <Switch
          id="mascot-read-aloud"
          aria-label="自动朗读"
          checked={Boolean(savedProvider && appearance.readAloud)}
          disabled={!savedProvider}
          onCheckedChange={appearance.setReadAloud}
        />
        {loadError ? (
          <Button
            variant="link"
            size="sm"
            type="button"
            className="ms-auto"
            onClick={speech.loadError ? speech.reload : onReloadProviders}
          >
            重新读取
          </Button>
        ) : loading ? (
          <span role="status" className="ms-auto text-xs text-muted-foreground">
            正在读取…
          </span>
        ) : (
          <>
            <span
              className="truncate text-xs text-muted-foreground"
              title={
                savedProvider && saved
                  ? `${savedProvider.name} · ${saved.model} · ${summary}`
                  : summary
              }
            >
              {summary}
            </span>
            <div className="ms-auto flex items-center gap-1">
              {savedProvider && !draft && sampleButton}
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-haspopup="dialog"
                onClick={() =>
                  edit(
                    saved ??
                      initialBinding(
                        choices.length === 1 ? choices[0] : undefined,
                      ),
                  )
                }
              >
                {editLabel}
                <ChevronRight data-icon="inline-end" />
              </Button>
            </div>
          </>
        )}
      </div>
      {loadError && <FieldError>{loadError}</FieldError>}
      {!draft && error && <FieldError>{error}</FieldError>}
      {draft && !loading && !loadError && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) edit(null);
          }}
        >
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editLabel}</DialogTitle>
              <DialogDescription>
                在总览朗读助手的开场和回复，点击页面即可打断。
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              className="flex min-w-0 flex-col gap-5"
            >
              <FieldGroup className="gap-4" inert={saving}>
                <Field className="gap-2">
                  <div className="flex items-center justify-between">
                    <FieldLabel htmlFor="speech-provider">
                      语音供应商
                    </FieldLabel>
                    <Button
                      variant="link"
                      size="xs"
                      type="button"
                      onClick={() => {
                        stop.current();
                        onOpenProviders();
                      }}
                    >
                      管理供应商
                    </Button>
                  </div>
                  <SelectField
                    id="speech-provider"
                    autoFocus={Boolean(initialProviderId)}
                    value={selected?.id ?? ""}
                    items={[
                      { value: "", label: "选择支持语音合成的供应商" },
                      ...choices.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    onValueChange={(value) =>
                      edit(initialBinding(choices.find((p) => p.id === value)))
                    }
                  />
                </Field>
                <Field className="gap-2">
                  <FieldLabel htmlFor="speech-model">语音模型</FieldLabel>
                  <SelectField
                    id="speech-model"
                    required
                    disabled={!selected}
                    value={draft.model}
                    items={[
                      { value: "", label: "选择语音模型", disabled: true },
                      ...modelsFor(selected).map((m) => ({
                        value: m.id,
                        label: m.label || m.id,
                      })),
                    ]}
                    onValueChange={(model) =>
                      edit({
                        ...draft,
                        model,
                        voice: voicesFor(model)[0]?.id ?? "",
                      })
                    }
                  />
                </Field>
                <Field className="gap-2">
                  <FieldLabel htmlFor="speech-voice">音色</FieldLabel>
                  {voices.length > 0 ? (
                    <SelectField
                      id="speech-voice"
                      value={selectedVoice?.id ?? ""}
                      items={[
                        ...voices.map(({ id, label }) => ({
                          value: id,
                          label,
                        })),
                        { value: "", label: "自定义音色" },
                      ]}
                      onValueChange={(voice) => edit({ ...draft, voice })}
                    />
                  ) : (
                    <Input
                      id="speech-voice"
                      required
                      disabled={!selected}
                      placeholder="输入该模型的音色 ID"
                      value={draft.voice}
                      onChange={(e) =>
                        edit({ ...draft, voice: e.target.value })
                      }
                    />
                  )}
                </Field>
                {voices.length > 0 && !selectedVoice && (
                  <Field className="gap-2">
                    <FieldLabel htmlFor="speech-custom-voice">
                      自定义音色 ID
                    </FieldLabel>
                    <Input
                      id="speech-custom-voice"
                      autoFocus
                      required
                      value={draft.voice}
                      onChange={(e) =>
                        edit({ ...draft, voice: e.target.value })
                      }
                    />
                  </Field>
                )}
              </FieldGroup>
              {error && <FieldError>{error}</FieldError>}
              <div className="flex flex-wrap items-center justify-end gap-2">
                {sampleButton}
                <Button
                  variant="outline"
                  size="sm"
                  className="ms-auto"
                  type="button"
                  disabled={saving}
                  onClick={() => edit(null)}
                >
                  取消
                </Button>
                <Button size="sm" type="submit" disabled={!valid || saving}>
                  {saving ? "保存中…" : "保存声音"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
