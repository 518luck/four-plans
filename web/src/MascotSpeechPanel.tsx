import { speechModels, voicesFor } from "../../shared/modelCatalog.mts";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Play, Square } from "lucide-react";
import type { LlmProviderConfig, SpeechBinding } from "../../shared/contracts";
import { LiquidToggle } from "./interactions";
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
}: {
  speech: SpeechSettingsState;
  providers: LlmProviderConfig[] | null;
  providerError: string;
  onReloadProviders: () => void;
  appearance: MascotAppearance;
  onOpenProviders: () => void;
}) {
  const [draft, setDraft] = useState<SpeechBinding | null>(null);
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
  const selected = choices.find((p) => p.id === draft?.providerId);
  function modelsFor(provider?: LlmProviderConfig) {
    if (!provider) return [];
    const options = speechModels(provider);
    if (
      saved?.providerId === provider.id &&
      !options.some((m) => m.id === saved.model)
    )
      options.push({ id: saved.model });
    return options;
  }
  function initialBinding(provider?: LlmProviderConfig) {
    const model = modelsFor(provider)[0]?.id ?? "";
    return {
      providerId: provider?.id ?? "",
      model,
      voice: voicesFor(model)[0] ?? "",
    };
  }
  const voices = voicesFor(draft?.model ?? "");
  const loading = saved === undefined || providers === null;
  const loadError = speech.loadError || providerError;
  const valid = Boolean(selected && draft?.model.trim() && draft.voice.trim());
  const summary =
    saved && savedProvider
      ? [savedProvider.name, saved.model, saved.voice].join(" · ")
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
    <button
      className="button secondary small"
      type="button"
      disabled={saving || (draft ? !valid : !savedProvider)}
      onClick={() => preview(sample)}
    >
      {playing ? <Square size={13} /> : <Play size={13} />}
      {playing ? "停止试听" : "试听"}
    </button>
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
        <LiquidToggle
          ariaLabel="自动朗读"
          checked={Boolean(savedProvider && appearance.readAloud)}
          disabled={!savedProvider}
          onChange={(value) =>
            appearance.setConversationPreference("readAloud", value)
          }
        />
      </div>
      {loadError ? (
        <div className="speech-controls" role="status">
          {loadError}
          <button
            type="button"
            className="button secondary small"
            onClick={speech.loadError ? speech.reload : onReloadProviders}
          >
            重新读取
          </button>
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
                  <label htmlFor="speech-provider">语音供应商</label>
                  <button
                    className="speech-link"
                    type="button"
                    onClick={() => {
                      stop.current();
                      onOpenProviders();
                    }}
                  >
                    管理供应商
                  </button>
                </div>
                <select
                  id="speech-provider"
                  value={selected?.id ?? ""}
                  onChange={(e) =>
                    edit(
                      initialBinding(
                        choices.find((p) => p.id === e.target.value),
                      ),
                    )
                  }
                >
                  <option value="">选择支持语音合成的供应商</option>
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <small>
                  使用供应商已保存的 API Key，需支持 /audio/speech 接口。
                </small>
                <div className="speech-fields">
                  <label>
                    <span id="speech-model-label">语音模型</span>
                    <select
                      aria-labelledby="speech-model-label"
                      required
                      disabled={!selected}
                      value={draft.model}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          model: e.target.value,
                          voice: voicesFor(e.target.value)[0] ?? "",
                        })
                      }
                    >
                      <option value="" disabled>
                        选择语音模型
                      </option>
                      {modelsFor(selected).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label || m.id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span id="speech-voice-label">音色</span>
                    {voices.length > 0 ? (
                      <select
                        aria-labelledby="speech-voice-label"
                        value={voices.includes(draft.voice) ? draft.voice : ""}
                        onChange={(e) =>
                          edit({ ...draft, voice: e.target.value })
                        }
                      >
                        {voices.map((v) => (
                          <option key={v} value={v}>
                            {v.startsWith(draft.model + ":")
                              ? v.slice(draft.model.length + 1)
                              : v}
                          </option>
                        ))}
                        <option value="">自定义音色</option>
                      </select>
                    ) : (
                      <input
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
                  </label>
                  {voices.length > 0 && !voices.includes(draft.voice) && (
                    <label>
                      自定义音色 ID
                      <input
                        autoFocus
                        required
                        value={draft.voice}
                        onChange={(e) =>
                          edit({ ...draft, voice: e.target.value })
                        }
                      />
                    </label>
                  )}
                </div>
              </fieldset>
              <div className="speech-controls">
                <button
                  className="button primary small"
                  type="submit"
                  disabled={!valid || saving}
                >
                  {saving ? "保存中…" : "保存声音"}
                </button>
                {sampleButton}
                <button
                  className="speech-link"
                  type="button"
                  disabled={saving}
                  onClick={() => edit(null)}
                >
                  取消
                </button>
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
                <button
                  className="button secondary small"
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
                </button>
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
