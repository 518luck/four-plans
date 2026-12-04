import { useState } from "react";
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
          <button
            type="button"
            className="button secondary"
            onClick={config.reload}
          >
            重新读取
          </button>
        )}
      </div>
    );
  }

  if (available.length === 0) {
    return (
      <div className="mascot-binding-status">
        <p>配置带 API Key 的模型供应商后，即可选择聊天模型。</p>
        <button
          type="button"
          className="button secondary"
          onClick={onOpenProviders}
        >
          去配置模型供应商
        </button>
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
          <button
            type="submit"
            className="button primary"
            disabled={!valid || !changed}
          >
            {config.saving ? "保存中…" : "保存模型绑定"}
          </button>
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
        <label>
          默认身份
          <select
            aria-label="默认身份"
            value={config.selectedPersona}
            disabled={!config.settings || !config.roles || config.saving}
            onChange={(event) => config.changePersona(event.target.value)}
          >
            {!config.roles && (
              <option value={config.selectedPersona}>正在读取角色…</option>
            )}
            {config.roles?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {config.roleLoadError && (
          <p role="alert" className="mascot-chat-error">
            {config.roleLoadError}{" "}
            <button
              type="button"
              className="button secondary small"
              onClick={config.reload}
            >
              重新读取
            </button>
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
