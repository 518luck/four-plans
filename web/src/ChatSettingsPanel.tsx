import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useState } from "react";
import AiChatRoleOptions from "./AiChatRoleOptions";
import LlmBindingFields from "./LlmBindingFields";
import type { MascotSettingsState } from "./useMascotSettings";

function ChatBindingForm({
  config,
  onOpenProviders,
}: {
  config: MascotSettingsState;
  onOpenProviders: () => void;
}) {
  const {
    settings,
    available,
    providers,
    providerLoadError,
    settingsLoadError,
  } = config;
  const [binding, setBinding] = useState({
    providerId: settings?.providerId ?? "",
    model: settings?.model ?? "",
  });
  const selected = available.find(({ id }) => id === binding.providerId);
  const model = binding.model.trim() || selected?.defaultModel || "";

  if (!settings || providers === null) {
    const error = settingsLoadError || providerLoadError;
    return (
      <div className="mascot-binding-status" role="status">
        <p>{error || "正在读取 AI 聊天设置…"}</p>
        {error && (
          <Button variant="outline" type="button" onClick={config.reload}>
            重新读取
          </Button>
        )}
      </div>
    );
  }

  if (available.length === 0) {
    return (
      <div className="mascot-binding-status">
        <p>配置带 API Key 的模型供应商后，即可选择聊天模型。</p>
        <Button variant="outline" type="button" onClick={onOpenProviders}>
          去配置模型供应商
        </Button>
      </div>
    );
  }

  const valid = Boolean(selected && model) || !binding.providerId;
  const changed =
    binding.providerId !== settings.providerId || model !== settings.model;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && changed)
          void config.save({
            providerId: binding.providerId,
            model,
          });
      }}
    >
      <fieldset className="settings-field-group" disabled={config.saving}>
        <LlmBindingFields
          providers={available}
          binding={binding}
          onChange={setBinding}
          allowUnbound
        />
        <div className="settings-reminder-actions">
          <Button type="submit" disabled={!valid || !changed}>
            {config.saving ? "保存中…" : "保存模型绑定"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

export default function ChatSettingsPanel({
  config,
  onOpenProviders,
}: {
  config: MascotSettingsState;
  onOpenProviders: () => void;
}) {
  return (
    <>
      <fieldset className="settings-field-group mascot-persona-field">
        <Label>
          默认身份
          <NativeSelect
            aria-label="默认身份"
            value={config.selectedPersona}
            disabled={!config.settings || !config.roles || config.saving}
            onChange={(event) => config.changePersona(event.target.value)}
          >
            {!config.roles && (
              <NativeSelectOption value={config.selectedPersona}>
                正在读取角色…
              </NativeSelectOption>
            )}
            <AiChatRoleOptions
              roles={config.roles}
              selected={config.selectedPersona}
            />
          </NativeSelect>
        </Label>
        {config.roleLoadError && (
          <p role="alert" className="mascot-chat-error">
            {config.roleLoadError}{" "}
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
      <ChatBindingForm
        key={JSON.stringify([
          config.settings?.providerId,
          config.settings?.model,
        ])}
        config={config}
        onOpenProviders={onOpenProviders}
      />
      {config.saveError?.field === "chat" && (
        <p className="mascot-chat-error" role="alert">
          {config.saveError.message}
        </p>
      )}
    </>
  );
}
