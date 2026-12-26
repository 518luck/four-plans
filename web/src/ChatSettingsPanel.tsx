import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import { useState } from "react";
import { useChatModels } from "./aiChatModels";
import { chatRoleOptions } from "./aiChatRoles";
import LlmBindingFields from "./LlmBindingFields";
import type { MascotSettingsState } from "./useMascotSettings";

type DefaultModelPanelProps = {
  config: MascotSettingsState;
  onOpenProviders: () => void;
  onNotify: (msg: string, error?: boolean) => void;
};

export function DefaultModelPanel(props: DefaultModelPanelProps) {
  const { settings, bound } = props.config;
  return (
    <ChatBindingForm
      key={JSON.stringify([settings?.providerId, settings?.model, bound])}
      {...props}
    />
  );
}

function ChatBindingForm({
  config,
  onOpenProviders,
  onNotify,
}: DefaultModelPanelProps) {
  const {
    settings,
    available,
    providers,
    providerLoadError,
    settingsLoadError,
  } = config;
  const { defaultModel, providerName } = useChatModels(
    available,
    settings,
    null,
  );
  const [binding, setBinding] = useState(() =>
    settings && config.bound
      ? { providerId: settings.providerId, model: settings.model }
      : { providerId: "", model: "" },
  );
  const selected = available.find(({ id }) => id === binding.providerId);
  const model = binding.model.trim() || selected?.defaultModel || "";

  if (!settings || providers === null) {
    const error = settingsLoadError || providerLoadError;
    return (
      <div className="mascot-binding-status" role="status">
        <p>{error || "正在读取默认模型…"}</p>
        {error && (
          <Button variant="outline" type="button" onClick={config.reload}>
            重新读取
          </Button>
        )}
      </div>
    );
  }

  const hasBinding = Boolean(settings.providerId || settings.model);
  if (available.length === 0) {
    return (
      <div className="mascot-binding-status">
        <p>
          {hasBinding && "原默认模型已不可用。"}
          请先配置带 API Key 的文本模型供应商。
        </p>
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
      className="llm-default-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!valid || !changed) return;
        const saved = await config.save(
          { providerId: binding.providerId, model },
          "defaultModel",
        );
        if (saved) onNotify("默认模型已保存");
      }}
    >
      <fieldset className="settings-field-group" disabled={config.saving}>
        <p className="llm-hint wrap-anywhere" role="status">
          {defaultModel
            ? `${hasBinding ? "新聊天默认使用" : "未绑定模型，新聊天自动选用"} ${providerName} · ${defaultModel.model}`
            : hasBinding
              ? "原默认模型已不可用，请重新选择。"
              : "暂无可自动选用的文本模型。请选择供应商并填写模型 ID。"}
        </p>
        <LlmBindingFields
          providers={available}
          binding={binding}
          onChange={setBinding}
          allowUnbound
        />
        <div className="settings-reminder-actions">
          <Button type="submit" disabled={!valid || !changed}>
            {config.saving ? "保存中…" : "保存默认模型"}
          </Button>
        </div>
        {config.saveError?.field === "defaultModel" && (
          <p className="mascot-chat-error" role="alert">
            {config.saveError.message}
          </p>
        )}
      </fieldset>
    </form>
  );
}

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
