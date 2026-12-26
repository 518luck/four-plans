import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldGroup, FieldError } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  modelFeatures,
  type ModelFeature,
} from "../../shared/modelDefaults.mts";
import type {
  ChatModelBinding,
  MascotChatSettings,
} from "../../shared/contracts";
import { useChatModels } from "./aiChatModels";
import LlmBindingFields from "./LlmBindingFields";
import ModelSelectField from "./ModelSelectField";
import { useToolCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

type Props = {
  config: MascotSettingsState;
  onOpenProviders: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onChanged: () => void;
};

export default function DefaultModelPanel(props: Props) {
  const { settings, settingsLoadError, reload, available } = props.config;
  if (!settings) {
    return (
      <div className="mascot-binding-status" role="status">
        <p>{settingsLoadError || "正在读取默认模型…"}</p>
        {settingsLoadError && (
          <Button variant="outline" type="button" onClick={reload}>
            重新读取
          </Button>
        )}
      </div>
    );
  }
  if (!available.length) {
    return (
      <div className="mascot-binding-status">
        <p>
          {settings.providerId && "原默认模型已不可用。"}
          请先配置带 API Key 的文本模型供应商。
        </p>
        <Button variant="outline" type="button" onClick={props.onOpenProviders}>
          去配置模型供应商
        </Button>
      </div>
    );
  }
  return (
    <TextDefaults
      key={JSON.stringify([
        settings.providerId,
        settings.model,
        settings.featureModels,
      ])}
      {...props}
      settings={settings}
    />
  );
}

const featureLabels: Record<ModelFeature, string> = {
  chat: "普通聊天",
  mascot: "多云对话",
  board: "询问多云",
  smallTalk: "主动搭话与关心",
  scheduled: "定时聊天",
  diary: "多云日记",
  side: "侧边聊天",
  compaction: "上下文压缩",
};

function TextDefaults({
  settings,
  config,
  onNotify,
  onChanged,
}: Props & { settings: MascotChatSettings }) {
  const { available, saving } = config;
  const [binding, setBinding] = useState({
    providerId: settings.providerId,
    model: settings.model,
  });
  const [overrides, setOverrides] = useState(settings.featureModels ?? {});
  const provider = available.find(({ id }) => id === binding.providerId);
  const model = binding.model.trim() || provider?.defaultModel || "";
  const { defaultModel, providerName } = useChatModels(
    available,
    settings,
    null,
  );
  const hasBinding = Boolean(settings.providerId || settings.model);
  const globalChanged =
    binding.providerId !== settings.providerId || model !== settings.model;
  const overridesChanged = modelFeatures.some((key) => {
    const last = settings.featureModels?.[key];
    const next = overrides[key];
    return last?.providerId !== next?.providerId || last?.model !== next?.model;
  });
  const valid =
    (!globalChanged || !binding.providerId || (provider && model)) &&
    (!overridesChanged ||
      Object.values(overrides).every((value) =>
        available.some((p) => p.id === value.providerId),
      ));
  const canSave = valid && !saving && (globalChanged || overridesChanged);
  function editFeature(key: ModelFeature, value?: ChatModelBinding) {
    const next = { ...overrides };
    if (value) next[key] = value;
    else delete next[key];
    setOverrides(next);
  }
  return (
    <form
      className="llm-default-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSave) return;
        const saved = await config.save(
          {
            ...(globalChanged && { providerId: binding.providerId, model }),
            ...(overridesChanged && { featureModels: overrides }),
          },
          "defaultModel",
        );
        if (saved) {
          onChanged();
          onNotify("默认模型已保存");
        }
      }}
    >
      <fieldset className="settings-field-group" disabled={saving}>
        <div>
          <h3>默认文本模型</h3>
          <p className="llm-hint wrap-anywhere" role="status">
            {hasBinding
              ? defaultModel
                ? `当前使用 ${providerName} · ${defaultModel.model}。更换后，所有跟随默认的功能会一起切换。`
                : "原默认模型已不可用，请重新选择供应商。"
              : "选择并保存一个模型，供下方功能共用。未绑定时，只有手动聊天会自动选择可用模型。"}
          </p>
        </div>
        <div className="model-default-grid">
          <LlmBindingFields
            providers={available}
            binding={binding}
            onChange={setBinding}
          />
        </div>
        <div>
          <h3>按功能选择</h3>
          <p className="llm-hint">
            已有会话和指定了模型的任务保留原选择。单独选择侧边聊天或上下文压缩模型时，对应的聊天记录会发送给所选模型。
          </p>
        </div>
        <FieldGroup className="model-default-grid">
          {modelFeatures.map((feature) => (
            <ModelSelectField
              key={feature}
              label={featureLabels[feature]}
              providers={available}
              inheritLabel={
                feature === "side"
                  ? "跟随主会话模型"
                  : feature === "compaction"
                    ? "跟随当前会话模型"
                    : "跟随默认模型"
              }
              value={overrides[feature]}
              onChange={(next) => editFeature(feature, next)}
              disabled={saving}
            />
          ))}
        </FieldGroup>
        <div className="settings-reminder-actions">
          <Button type="submit" disabled={!canSave}>
            {saving ? "保存中…" : "保存默认模型"}
          </Button>
          {Object.keys(overrides).length > 0 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOverrides({})}
            >
              恢复各项默认选择
            </Button>
          )}
        </div>
        {!valid && (
          <FieldError>请选择可用的模型，或取消不可用的绑定。</FieldError>
        )}
        {config.saveError?.field === "defaultModel" && (
          <FieldError>{config.saveError.message}</FieldError>
        )}
      </fieldset>
    </form>
  );
}

export function TitleModelSettings({
  config,
  active,
  onUnauthorized,
}: {
  config: MascotSettingsState;
  active: boolean;
  onUnauthorized: () => void;
}) {
  const { items, save, saving, error, loadError, retry } = useToolCatalog(
    active,
    onUnauthorized,
  );
  const title = items?.find((tool) => tool.name === "generate_title");
  if (loadError)
    return (
      <div role="alert">
        {loadError}{" "}
        <Button variant="link" type="button" onClick={retry}>
          重新读取
        </Button>
      </div>
    );
  if (!title) return null;
  return (
    <section className="model-default-section">
      <div className="flex items-center gap-3">
        <h3>自动生成标题</h3>
        <Switch
          aria-label="自动生成标题"
          checked={title.mode !== "off"}
          disabled={saving}
          onCheckedChange={(checked) =>
            void save({
              name: "generate_title",
              mode: checked ? "auto" : "off",
            })
          }
        />
      </div>
      {title.mode !== "off" && (
        <div className="model-default-grid">
          <ModelSelectField
            label="标题模型"
            providers={config.available}
            value={title.binding}
            inheritLabel="跟随聊天模型"
            disabled={saving}
            onChange={(value) =>
              void save({
                name: "generate_title",
                ...(value ?? { providerId: "", model: "" }),
              })
            }
          />
          <p className="llm-hint">
            普通聊天会将首轮问答发给标题模型。这里的更改自动保存，与「扩展」同步。
          </p>
        </div>
      )}
      {error && <FieldError>{error}</FieldError>}
    </section>
  );
}
