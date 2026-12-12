import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Check, ChevronDown } from "lucide-react";
import { chatRoleOptions } from "./aiChatRoles";
import type { MascotSettingsState } from "./useMascotSettings";

export default function MascotRolePicker({
  name,
  config,
}: {
  name: string;
  config: MascotSettingsState;
}) {
  const selected = config.selectedMascotPersona;
  const options = chatRoleOptions(config.roles ?? [], selected);
  const followDefault = "跟随 AI 聊天默认角色";
  const selectedName = selected
    ? options.find((role) => role.value === selected)?.label
    : config.settings && followDefault;
  const loadError = config.settingsLoadError || config.roleLoadError;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="mascot-role-trigger"
            aria-label={
              selectedName ? `${name}角色：${selectedName}` : `${name}角色`
            }
            title={
              selectedName
                ? `${name}角色 · ${selectedName}`
                : `设置${name}的角色`
            }
          />
        }
      >
        <span>{name}</span>
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        className="mascot-role-menu w-56 gap-1"
        aria-label={`${name}角色`}
      >
        <PopoverTitle>{name}角色</PopoverTitle>
        {loadError ? (
          <p role="alert">
            {loadError}{" "}
            <Button
              variant="outline"
              size="sm"
              type="button"
              className="mascot-role-retry"
              onClick={config.reload}
            >
              重试
            </Button>
          </p>
        ) : !config.settings || !config.roles ? (
          <p role="status">正在读取角色…</p>
        ) : (
          [
            { value: "", label: followDefault, disabled: false },
            ...options,
          ].map((role) => (
            <Button
              variant="ghost"
              key={role.value}
              type="button"
              className="mascot-role-option"
              aria-pressed={selected === role.value}
              disabled={config.saving || role.disabled}
              onClick={() => config.changeMascotPersona(role.value)}
            >
              <span>{role.label}</span>
              {selected === role.value && (
                <Check size={14} aria-hidden="true" />
              )}
            </Button>
          ))
        )}
        {config.saveError?.field === "mascotRole" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
