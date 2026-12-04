import MascotSpeechPanel from "./MascotSpeechPanel";
import type { SpeechSettingsState } from "./useSpeechSettings";
import {
  conversationPaces,
  defaultPersonality,
  isPersonality,
  personalities,
  personalityProfile,
} from "../../shared/mascotPersonalities.mts";
import {
  smallTalkLines,
  smallTalkText,
} from "../../shared/planConversation.mts";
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
}: {
  speechSettings: SpeechSettingsState;
  voicePicker?: { providerId: string; revision: number };
  onOpenProviders: () => void;
  appearance: MascotAppearance;
  theme: MascotTheme;
  config: MascotSettingsState;
}) {
  const selected = config.selectedPersonality ?? defaultPersonality;
  const profile = personalityProfile(selected);
  const pace = conversationPaces[profile.pace];
  const example = smallTalkLines.find(
    (line) =>
      line.scene === "any" &&
      (selected === defaultPersonality || profile.lines[line.id]),
  );
  return (
    <>
      <MascotSkinPicker theme={theme} appearance={appearance} />
      <fieldset className="settings-field-group mascot-conversation-field">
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
                  void config.save({
                    ...config.settings,
                    personality: target.value,
                  });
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
            {example && <p>「{smallTalkText(example, selected)}」</p>}
            <small>{pace.description}</small>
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
        {config.saveError?.field === "personality" && (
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
              总览空闲时，{appearance.name}
              会聊聊今日重点，也会找你闲聊。计划提醒到点时会优先提醒。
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
