import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { speechModels, voicesFor } from "../../shared/modelCatalog.mts";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Play, Square } from "lucide-react";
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
      ? [
          savedProvider.name,
          saved.model,
          voicesFor(saved.model).find(({ id }) => id === saved.voice)?.label ??
            saved.voice,
        ].join(" · ")
      : saved
        ? "原供应商不可用，请重新配置声音。"
        : "选择语音供应商、模型和音色后，即可开启朗读。";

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
  const sampleButton = sample && (
    <Button
      variant="outline"
      size="sm"
      type="button"
      disabled={saving || (draft ? !valid : !savedProvider)}
      onClick={() => preview(sample)}
    >
      {playing ? <Square size={13} /> : <Play size={13} />}
      {playing ? "停止试听" : "试听"}
    </Button>
  );
  return (
    <section
      className="mascot-speech-section"
      aria-labelledby="mascot-speech-title"
    >
      <div className="speech-header">
        <span className="speech-icon" aria-hidden="true">
          <AudioLines size={18} />
        </span>
        <div>
          <h3 id="mascot-speech-title">语音朗读</h3>
          <p>在总览朗读玩偶的开场和回复，点击页面可打断。</p>
        </div>
        <Switch
          aria-label="自动朗读"
          checked={Boolean(savedProvider && appearance.readAloud)}
          disabled={!savedProvider}
          onCheckedChange={(value) =>
            appearance.setConversationPreference("readAloud", value)
          }
        />
      </div>
      {loadError ? (
        <div className="speech-controls" role="status">
          {loadError}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={speech.loadError ? speech.reload : onReloadProviders}
          >
            重新读取
          </Button>
        </div>
      ) : loading ? (
        <p role="status">正在读取语音配置…</p>
      ) : (
        <div className="speech-config">
          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <fieldset className="settings-field-group" disabled={saving}>
                <div className="speech-provider-label">
                  <Label htmlFor="speech-provider">语音供应商</Label>
                  <Button
                    variant="ghost"
                    className="speech-link"
                    type="button"
                    onClick={() => {
                      stop.current();
                      onOpenProviders();
                    }}
                  >
                    管理供应商
                  </Button>
                </div>
                <NativeSelect
                  id="speech-provider"
                  autoFocus={Boolean(initialProviderId)}
                  value={selected?.id ?? ""}
                  onChange={(e) =>
                    edit(
                      initialBinding(
                        choices.find((p) => p.id === e.target.value),
                      ),
                    )
                  }
                >
                  <NativeSelectOption value="">
                    选择支持语音合成的供应商
                  </NativeSelectOption>
                  {choices.map((p) => (
                    <NativeSelectOption key={p.id} value={p.id}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <small>使用模型供应商中已保存的 API Key。</small>
                <div className="speech-fields">
                  <Label>
                    <span id="speech-model-label">语音模型</span>
                    <NativeSelect
                      aria-labelledby="speech-model-label"
                      required
                      disabled={!selected}
                      value={draft.model}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          model: e.target.value,
                          voice: voicesFor(e.target.value)[0]?.id ?? "",
                        })
                      }
                    >
                      <NativeSelectOption value="" disabled>
                        选择语音模型
                      </NativeSelectOption>
                      {modelsFor(selected).map((m) => (
                        <NativeSelectOption key={m.id} value={m.id}>
                          {m.label || m.id}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Label>
                  <Label>
                    <span id="speech-voice-label">音色</span>
                    {voices.length > 0 ? (
                      <NativeSelect
                        aria-labelledby="speech-voice-label"
                        value={selectedVoice?.id ?? ""}
                        onChange={(e) =>
                          edit({ ...draft, voice: e.target.value })
                        }
                      >
                        {voices.map(({ id, label }) => (
                          <NativeSelectOption key={id} value={id}>
                            {label}
                          </NativeSelectOption>
                        ))}
                        <NativeSelectOption value="">
                          自定义音色
                        </NativeSelectOption>
                      </NativeSelect>
                    ) : (
                      <Input
                        aria-labelledby="speech-voice-label"
                        required
                        disabled={!selected}
                        placeholder="输入该模型的音色 ID"
                        value={draft.voice}
                        onChange={(e) =>
                          edit({ ...draft, voice: e.target.value })
                        }
                      />
                    )}
                  </Label>
                  {voices.length > 0 && !selectedVoice && (
                    <Label>
                      自定义音色 ID
                      <Input
                        autoFocus
                        required
                        value={draft.voice}
                        onChange={(e) =>
                          edit({ ...draft, voice: e.target.value })
                        }
                      />
                    </Label>
                  )}
                </div>
              </fieldset>
              <div className="speech-controls">
                <Button size="sm" type="submit" disabled={!valid || saving}>
                  {saving ? "保存中…" : "保存声音"}
                </Button>
                {sampleButton}
                <Button
                  variant="ghost"
                  className="speech-link"
                  type="button"
                  disabled={saving}
                  onClick={() => edit(null)}
                >
                  取消
                </Button>
              </div>
            </form>
          ) : (
            <div className="speech-summary">
              <span>
                <strong>朗读声音</strong>
                <small>{summary}</small>
              </span>
              <div className="speech-controls">
                {savedProvider && sampleButton}
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() =>
                    edit(
                      saved ??
                        initialBinding(
                          choices.length === 1 ? choices[0] : undefined,
                        ),
                    )
                  }
                >
                  {saved ? "编辑声音" : "配置声音"}
                </Button>
              </div>
            </div>
          )}
          {error && (
            <p className="mascot-chat-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
