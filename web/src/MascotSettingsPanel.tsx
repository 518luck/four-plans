import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import SelectField from "./SelectField";
import { chatRoleOptions } from "./aiChatRoles";
import MascotSpeechPanel from "./MascotSpeechPanel";
import type { SpeechSettingsState } from "./useSpeechSettings";
import {
  canInitiateChat,
  defaultPersonality,
  isPersonality,
  personalities,
  personalityTuning,
} from "../../shared/mascotPersonalities.mts";
import MascotSkinPicker from "./MascotSkinPicker";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";
import type { MascotSettingsState } from "./useMascotSettings";
import "./settings.css";

function chatFrequency(config: MascotSettingsState) {
  const selected = config.selectedPersonality;
  if (!selected) return;
  if (!canInitiateChat(selected)) return "不主动搭话，照常提醒";
  if (!config.bound) return "配置聊天模型后可闲聊";
  const {
    pauseMinutes: [min, max],
  } = personalityTuning(selected, config.settings?.personalityOverrides);
  const unit = Number.isInteger(min) && Number.isInteger(max) ? "分钟" : "秒";
  const format = (minutes: number) =>
    unit === "分钟" ? minutes : Math.round(minutes * 60);
  const interval = min === max ? format(min) : `${format(min)}–${format(max)}`;
  return `约每 ${interval} ${unit}搭话一次`;
}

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
  const defaultRole = chatRoleOptions(
    config.roles ?? [],
    config.selectedPersona,
  ).find(({ value }) => value === config.selectedPersona);
  const generalRole = config.roles?.find(
    ({ id, enabled }) => id === "general" && enabled,
  );
  const followsCoach =
    !config.selectedMascotPersona &&
    defaultRole?.value === "quit_coach" &&
    !defaultRole.disabled;
  const disabled = !config.settings || config.saving;
  const loadError = config.settingsLoadError || config.roleLoadError;

  return (
    <>
      <MascotSkinPicker theme={theme} appearance={appearance} />
      <FieldGroup className="grid grid-cols-2 items-start gap-4 py-4 sm:gap-6">
        <Field className="min-w-0 gap-2" data-disabled={disabled || undefined}>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="mascot-personality">聊天性格</FieldLabel>
            <Button
              variant="link"
              size="xs"
              type="button"
              aria-haspopup="dialog"
              aria-expanded={testing}
              disabled={disabled}
              onClick={() => onTestingChange(true)}
            >
              性格测试
            </Button>
          </div>
          <SelectField
            id="mascot-personality"
            value={config.selectedPersonality ?? defaultPersonality}
            disabled={disabled}
            aria-describedby="mascot-personality-preview"
            items={Object.entries(personalities).map(([value, preset]) => ({
              value,
              label: preset.label,
            }))}
            onValueChange={(personality) => {
              if (isPersonality(personality))
                void config.save({ personality }, "personality");
            }}
          />
          <small
            id="mascot-personality-preview"
            className="text-xs text-muted-foreground"
          >
            {chatFrequency(config)}
          </small>
          {!testing && config.saveError?.field === "personality" && (
            <FieldError>{config.saveError.message}</FieldError>
          )}
        </Field>
        <Field
          className="min-w-0 gap-2"
          data-disabled={disabled || !config.roles || undefined}
        >
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="mascot-role">助手角色</FieldLabel>
            <Button
              variant="link"
              size="xs"
              type="button"
              onClick={onManageRoles}
            >
              管理角色
            </Button>
          </div>
          <SelectField
            id="mascot-role"
            value={config.selectedMascotPersona}
            disabled={disabled || !config.roles}
            aria-describedby={followsCoach ? "mascot-role-note" : undefined}
            onValueChange={config.changeMascotPersona}
            items={[
              {
                value: "",
                label: defaultRole
                  ? `跟随默认 · ${defaultRole.label}`
                  : "跟随 AI 聊天默认角色",
              },
              ...chatRoleOptions(
                config.roles ?? [],
                config.selectedMascotPersona,
              ),
            ]}
          />
          {followsCoach && (
            <small
              id="mascot-role-note"
              className="text-xs text-muted-foreground"
            >
              没有戒烟档案时
              {generalRole ? `使用${generalRole.name}` : "不使用角色"}
            </small>
          )}
          {config.saveError?.field === "mascotRole" && (
            <FieldError>{config.saveError.message}</FieldError>
          )}
        </Field>
      </FieldGroup>
      {loadError && (
        <div className="flex items-center gap-2 pb-3" role="status">
          <span>{loadError}</span>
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
