import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import AiChatRoleOptions from "./AiChatRoleOptions";
import { chatRoleOptions } from "./aiChatRoles";
import MascotSpeechPanel from "./MascotSpeechPanel";
import type { SpeechSettingsState } from "./useSpeechSettings";
import {
  defaultPersonality,
  isPersonality,
  personalities,
  personalityTuning,
} from "../../shared/mascotPersonalities.mts";
import MascotSkinPicker from "./MascotSkinPicker";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";
import type { MascotSettingsState } from "./useMascotSettings";
import "./settings.css";

export default function MascotSettingsPanel({
  speechSettings,
  voiceProviderId,
  onManageRoles,
  onOpenProviders,
  appearance,
  theme,
  config,
  testing,
  onTestingChange,
}: {
  speechSettings: SpeechSettingsState;
  voiceProviderId?: string;
  onManageRoles: () => void;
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
  const defaultRole = chatRoleOptions(
    config.roles ?? [],
    config.selectedPersona,
  ).find(({ id }) => id === config.selectedPersona);
  const generalRole = config.roles?.find(
    ({ id, enabled }) => id === "general" && enabled,
  );

  return (
    <>
      <MascotSkinPicker theme={theme} appearance={appearance} />
      <fieldset className="settings-field-group mascot-conversation-field">
        <div className="mascot-personality-row">
          <div className="mascot-personality">
            <Label>
              聊天性格
              <NativeSelect
                aria-label="聊天性格"
                value={selected}
                disabled={!config.settings || config.saving}
                aria-describedby="mascot-personality-preview"
                onChange={({ target }) => {
                  if (config.settings && isPersonality(target.value))
                    void config.save(
                      { personality: target.value },
                      "personality",
                    );
                }}
              >
                {Object.entries(personalities).map(([id, preset]) => (
                  <NativeSelectOption key={id} value={id}>
                    {preset.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Label>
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
            <Switch
              checked={testing}
              aria-label="性格测试"
              disabled={!config.settings || config.saving}
              onCheckedChange={onTestingChange}
            />
          </div>
        </div>
        {config.settingsLoadError && (
          <div className="settings-reminder-fallback" role="status">
            <p>{config.settingsLoadError}</p>
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={config.reload}
            >
              重新读取
            </Button>
          </div>
        )}
        {!testing && config.saveError?.field === "personality" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
      </fieldset>
      <div className="settings-list">
        <div className="settings-row mascot-role-row">
          <Label htmlFor="mascot-role">
            助手角色
            {!config.selectedMascotPersona &&
              defaultRole?.enabled &&
              defaultRole.id === "quit_coach" && (
                <small>
                  有戒烟档案时跟随该角色，否则
                  {generalRole ? `使用${generalRole.name}` : "不使用角色"}。
                </small>
              )}
          </Label>
          <div className="mascot-role-controls">
            <NativeSelect
              id="mascot-role"
              value={config.selectedMascotPersona}
              disabled={!config.settings || !config.roles || config.saving}
              onChange={({ target }) =>
                config.changeMascotPersona(target.value)
              }
            >
              <NativeSelectOption value="">
                {defaultRole
                  ? `跟随 AI 聊天默认角色 · ${defaultRole.name}`
                  : "跟随 AI 聊天默认角色"}
              </NativeSelectOption>
              <AiChatRoleOptions
                roles={config.roles}
                selected={config.selectedMascotPersona}
              />
            </NativeSelect>
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={onManageRoles}
            >
              管理角色
            </Button>
          </div>
        </div>
        {config.saveError?.field === "mascotRole" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
        <div className="settings-row">
          <span>
            主动聊天
            <small>
              登录后进入总览时，{appearance.name}
              会先打个招呼。之后会按聊天性格设定的节奏，或在你操作计划时搭话。到点的计划提醒优先。
            </small>
          </span>
          <Switch
            checked={appearance.proactive}
            aria-label="主动聊天"
            onCheckedChange={(value) =>
              appearance.setConversationPreference("proactive", value)
            }
          />
        </div>
      </div>
      <MascotSpeechPanel
        initialProviderId={voiceProviderId}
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
