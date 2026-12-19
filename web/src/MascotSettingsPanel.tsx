import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Field,
  FieldError,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import SelectField from "./SelectField";
import { chatRoleOptions } from "./aiChatRoles";
import MascotExpressionPanel from "./MascotExpressionPanel";
import MascotSpeechPanel from "./MascotSpeechPanel";
import type { SpeechSettingsState } from "./useSpeechSettings";
import { defaultPersonality } from "../../shared/mascotPersonalities.mts";
import { personalityChoices } from "./personalityChoices";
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
}: {
  speechSettings: SpeechSettingsState;
  voiceProviderId?: string;
  onManageRoles: () => void;
  onOpenProviders: () => void;
  appearance: MascotAppearance;
  theme: MascotTheme;
  config: MascotSettingsState;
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
          <FieldLabel className="min-h-6" htmlFor="mascot-personality">
            聊天性格
          </FieldLabel>
          <SelectField
            id="mascot-personality"
            value={config.selectedPersonality ?? defaultPersonality}
            disabled={disabled}
            items={personalityChoices(config.settings?.personalityOverrides)}
            onValueChange={(personality) => {
              void config.save({ personality }, "personality");
            }}
          />
          {config.saveError?.field === "personality" && (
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
        <Field
          orientation="horizontal"
          className="col-span-2"
          data-disabled={disabled || undefined}
        >
          <FieldContent>
            <FieldLabel htmlFor="personal-diary-access">
              允许助手查阅「我的日记」
            </FieldLabel>
            <FieldDescription>
              在助手对话中按需把相关片段发给所选模型。主动关心时查阅还需在「记忆与感知」中单独开启。关闭此处会一并撤销授权，已有聊天记录会保留。
            </FieldDescription>
            {config.saveError?.field === "personalDiaryAccess" && (
              <FieldError>{config.saveError.message}</FieldError>
            )}
          </FieldContent>
          <Switch
            id="personal-diary-access"
            disabled={disabled}
            checked={config.settings?.personalDiaryAccess === true}
            onCheckedChange={(personalDiaryAccess) =>
              void config.save({ personalDiaryAccess }, "personalDiaryAccess")
            }
          />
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
      <MascotExpressionPanel appearance={appearance} theme={theme} />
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
