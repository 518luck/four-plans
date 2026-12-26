import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import { chatRoleOptions } from "./aiChatRoles";
import type { MascotSettingsState } from "./useMascotSettings";

export default function ChatSettingsPanel({
  config,
}: {
  config: MascotSettingsState;
}) {
  const loadError = config.settingsLoadError || config.roleLoadError;
  return (
    <>
      <fieldset className="settings-field-group mascot-persona-field">
        <Label>
          默认身份
          <SelectField
            aria-label="默认身份"
            value={config.selectedPersona}
            disabled={!config.settings || !config.roles || config.saving}
            items={
              config.roles
                ? chatRoleOptions(config.roles, config.selectedPersona)
                : [{ value: config.selectedPersona, label: "正在读取角色…" }]
            }
            onValueChange={config.changePersona}
          />
        </Label>
        {loadError && (
          <p role="alert" className="mascot-chat-error">
            {loadError}{" "}
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={config.reload}
            >
              重新读取
            </Button>
          </p>
        )}
      </fieldset>
      {config.saveError?.field === "chat" && (
        <p className="mascot-chat-error" role="alert">
          {config.saveError.message}
        </p>
      )}
    </>
  );
}
