import { useId } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { MascotSettingsState } from "./useMascotSettings";

export default function MascotRolePicker({
  name,
  config,
}: {
  name: string;
  config: MascotSettingsState;
}) {
  const id = useId();
  const selected = config.selectedMascotPersona;
  const followDefault = "跟随 AI 聊天默认角色";
  const selectedName = selected
    ? config.roles?.find((role) => role.id === selected)?.name
    : config.settings && followDefault;
  const loadError = config.settingsLoadError || config.roleLoadError;

  return (
    <>
      <button
        type="button"
        className="mascot-role-trigger"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={
          selectedName ? `${name}角色：${selectedName}` : `${name}角色`
        }
        title={
          selectedName ? `${name}角色 · ${selectedName}` : `设置${name}的角色`
        }
      >
        <span>{name}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`${name}角色`}
        className="mascot-role-popover"
        onToggle={(event) => {
          if (event.newState === "open")
            event.currentTarget
              .querySelector<HTMLElement>(
                '[aria-pressed="true"], .mascot-role-retry',
              )
              ?.focus();
        }}
      >
        <h2>{name}角色</h2>
        {loadError ? (
          <p role="alert">
            {loadError}{" "}
            <button
              type="button"
              className="mascot-role-retry button secondary small"
              onClick={config.reload}
            >
              重试
            </button>
          </p>
        ) : !config.settings || !config.roles ? (
          <p role="status">正在读取角色…</p>
        ) : (
          [{ id: "", name: followDefault }, ...config.roles].map(
            (role) => (
              <button
                key={role.id}
                type="button"
                className="mascot-role-option"
                aria-pressed={selected === role.id}
                disabled={config.saving}
                onClick={() => config.changeMascotPersona(role.id)}
              >
                <span>{role.name}</span>
                {selected === role.id && <Check size={14} aria-hidden="true" />}
              </button>
            ),
          )
        )}
        {config.saveError?.field === "mascotRole" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
      </div>
    </>
  );
}
