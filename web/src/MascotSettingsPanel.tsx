import MascotSpeechPanel from "./MascotSpeechPanel";
import type { SpeechSettingsState } from "./useSpeechSettings";
import {
  defaultPersonality,
  isPersonality,
  personalities,
  personalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { LiquidToggle } from "./interactions";
import MascotSkinPicker from "./MascotSkinPicker";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";
import type { MascotSettingsState } from "./useMascotSettings";

export default function MascotSettingsPanel({
  speechSettings,
  voicePicker,
  onOpenProviders,
  appearance,
  theme,
  config,
  testing,
  onTestingChange,
}: {
  speechSettings: SpeechSettingsState;
  voicePicker?: { providerId: string; revision: number };
  onOpenProviders: () => void;
  appearance: MascotAppearance;
  theme: MascotTheme;
  config: MascotSettingsState;
  testing: boolean;
  onTestingChange: (open: boolean) => void;
}) {
  const selected = config.selectedPersonality ?? defaultPersonality;
  const tuning = personalityTuning(
    selected,
    config.settings?.personalityOverrides,
  );
  const [min, max] = tuning.pauseMinutes;
  const unit = Number.isInteger(min) && Number.isInteger(max) ? "分钟" : "秒";
  const format = (minutes: number) =>
    unit === "分钟" ? minutes : Math.round(minutes * 60);
  const interval = min === max ? format(min) : `${format(min)}–${format(max)}`;

  return (
    <>
      <MascotSkinPicker theme={theme} appearance={appearance} />
      <fieldset className="settings-field-group mascot-conversation-field">
        <div className="mascot-personality-row">
          <div className="mascot-personality">
            <label>
              聊天性格
              <select
                aria-label="聊天性格"
                value={selected}
                disabled={!config.settings || config.saving}
                aria-describedby="mascot-personality-preview"
                onChange={({ target }) => {
                  if (config.settings && isPersonality(target.value))
                    void config.save({ personality: target.value }, "personality");
                }}
              >
                {Object.entries(personalities).map(([id, preset]) => (
                  <option key={id} value={id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            <div
              id="mascot-personality-preview"
              className="mascot-personality-preview"
            >
              <small>
                每 {interval} {unit}可能搭话，操作触发概率{" "}
                {Math.round(tuning.smallTalkChance * 100)}%
              </small>
              {!config.bound && (
                <p>配置聊天模型后，多云会按性格生成日常搭话。</p>
              )}
            </div>
          </div>
          <div className="mascot-personality-test-switch">
            <span>测试</span>
            <LiquidToggle
              checked={testing}
              ariaLabel="性格测试"
              disabled={!config.settings || config.saving}
              onChange={onTestingChange}
            />
          </div>
        </div>
        {config.settingsLoadError && (
          <div className="settings-reminder-fallback" role="status">
            <p>{config.settingsLoadError}</p>
            <button
              type="button"
              className="button secondary small"
              onClick={config.reload}
            >
              重新读取
            </button>
          </div>
        )}
        {!testing && config.saveError?.field === "personality" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
      </fieldset>
      <div className="settings-list">
        <div className="settings-row">
          <span>
            主动聊天
            <small>
              登录后进入总览时，{appearance.name}
              会先打个招呼。之后会按聊天性格设定的节奏，或在你操作计划时搭话。到点的计划提醒优先。
            </small>
          </span>
          <LiquidToggle
            checked={appearance.proactive}
            ariaLabel="主动聊天"
            onChange={(value) =>
              appearance.setConversationPreference("proactive", value)
            }
          />
        </div>
      </div>
      <MascotSpeechPanel
        key={voicePicker?.revision}
        initialProviderId={voicePicker?.providerId}
        speech={speechSettings}
        providers={config.providers}
        providerError={config.providerLoadError}
        onReloadProviders={config.reload}
        appearance={appearance}
        onOpenProviders={onOpenProviders}
      />
    </>
  );
}
