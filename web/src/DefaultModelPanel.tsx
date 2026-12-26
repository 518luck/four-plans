import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  textModelTargets,
  type TextModelTarget,
} from "../../shared/modelDefaults.mts";
import type {
  ChatModelBinding,
  LlmProviderConfig,
  MascotChatSettings,
  QuitAdviceSettings,
} from "../../shared/contracts";
import { ApiError, getAdviceSettings } from "./api";
import { adviceModelBinding, featureModelOptions } from "./aiChatModels";
import FeatureModelPicker from "./FeatureModelPicker";
import AiAdviceSettingsPanel from "./AiAdviceSettingsPanel";
import LlmBindingFields from "./LlmBindingFields";
import { useToolCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

type Props = {
  config: MascotSettingsState;
  active: boolean;
  adviceRef: (section: HTMLElement | null) => void;
  onUnauthorized: () => void;
  onOpenProviders: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onChanged: () => void;
};

export default function DefaultModelPanel({
  config,
  active,
  adviceRef,
  onUnauthorized,
  onOpenProviders,
  onNotify,
  onChanged,
}: Props) {
  const { settings, settingsLoadError, available } = config;
  const tools = useToolCatalog(active, onUnauthorized);
  const title = tools.items?.find((tool) => tool.name === "generate_title");
  const [advice, setAdvice] = useState<QuitAdviceSettings | null>(null);
  const [adviceError, setAdviceError] = useState("");
  const [savingAdvice, setSavingAdvice] = useState(false);
  useEffect(() => {
    if (!active || advice || adviceError) return;
    let cancelled = false;
    void getAdviceSettings().then(
      (result) => {
        if (!cancelled) setAdvice(result);
      },
      (error: Error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setAdviceError(error.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [active, advice, adviceError, onUnauthorized]);

  const loadError = settingsLoadError || tools.loadError || adviceError;
  const busy = config.saving || tools.saving || savingAdvice;
  return (
    <>
      {loadError ? (
        <div role="alert" className="settings-reminder-fallback">
          {loadError}
          <Button
            variant="outline"
            type="button"
            onClick={() => {
              if (settingsLoadError) config.reload();
              if (tools.loadError) tools.retry();
              setAdviceError("");
            }}
          >
            重新读取
          </Button>
        </div>
      ) : !settings || !title || !advice ? (
        <p className="llm-hint" role="status">
          正在读取默认模型…
        </p>
      ) : !available.length ? (
        <div className="settings-reminder-fallback pb-4">
          <p>
            {settings.providerId && "原默认模型已不可用。"}请先配置带 API Key
            的文本模型供应商。
          </p>
          <Button variant="outline" type="button" onClick={onOpenProviders}>
            去配置模型供应商
          </Button>
        </div>
      ) : (
        <TextDefaults
          settings={settings}
          providers={available}
          bindings={{
            ...settings.featureModels,
            title: title.binding,
            advice: adviceModelBinding(available, advice),
          }}
          busy={busy}
          saving={config.saving}
          error={
            config.saveError?.field === "defaultModel"
              ? config.saveError.message
              : ""
          }
          onSave={async (target, binding) => {
            if (target === "global" && !binding.providerId) {
              if (await config.save(binding, "defaultModel")) {
                onChanged();
                onNotify("已清除全局默认，单独设置已保留");
              }
              return;
            }
            const result = await config.applyModel({
              ...binding,
              targets: target === "global" ? "all" : [target],
            });
            if (!result) return;
            tools.setItems(result.tools);
            setAdvice(result.advice);
            onChanged();
            onNotify(
              target === "global"
                ? "所有功能已跟随全局默认模型"
                : binding.model
                  ? `${featureLabels[target]}已使用 ${binding.model}`
                  : `${featureLabels[target]}已恢复跟随`,
            );
          }}
        />
      )}
      {title && (
        <section className="model-default-section">
          <div className="model-switch-row">
            <Label>
              自动生成标题
              <Switch
                aria-label="自动生成标题"
                checked={title.mode !== "off"}
                disabled={busy}
                onCheckedChange={(checked) =>
                  void tools.save({
                    name: "generate_title",
                    mode: checked ? "auto" : "off",
                  })
                }
              />
            </Label>
            <p>将新聊天的首轮问答发给标题模型，生成会话标题。</p>
          </div>
          {tools.error && <FieldError>{tools.error}</FieldError>}
        </section>
      )}
      <section
        id="settings-sec-ai-advice"
        ref={loadError || (advice && settings && title) ? adviceRef : undefined}
        className="model-default-section"
      >
        {advice && settings && (
          <AiAdviceSettingsPanel
            providers={available}
            defaultModel={settings.providerId ? settings : null}
            settings={advice}
            disabled={busy}
            onSaving={setSavingAdvice}
            onSaved={(value) => {
              setAdvice(value);
              onChanged();
            }}
            onUnauthorized={onUnauthorized}
            onNotify={onNotify}
          />
        )}
      </section>
    </>
  );
}

const featureLabels: Record<TextModelTarget, string> = {
  chat: "普通聊天",
  mascot: "多云对话",
  board: "询问多云",
  smallTalk: "主动搭话与关心",
  scheduled: "定时聊天",
  diary: "多云日记",
  side: "侧边聊天",
  compaction: "上下文压缩",
  title: "自动生成标题",
  advice: "戒烟劝告",
};

const sessionLabels: Partial<Record<TextModelTarget, string>> = {
  side: "跟随主会话",
  compaction: "跟随当前会话",
  title: "跟随聊天模型",
};

type Target = "global" | TextModelTarget;

function TextDefaults({
  settings,
  providers,
  bindings,
  busy,
  saving,
  error,
  onSave,
}: {
  settings: MascotChatSettings;
  providers: LlmProviderConfig[];
  bindings: Partial<Record<TextModelTarget, ChatModelBinding>>;
  busy: boolean;
  saving: boolean;
  error: string;
  onSave: (target: Target, binding: ChatModelBinding) => Promise<void>;
}) {
  const [binding, setBinding] = useState<ChatModelBinding>({
    providerId: settings.providerId,
    model: settings.model,
  });
  const [action, setAction] = useState<Target>("global");
  const { providerId } = binding;
  const model = binding.model.trim();
  const changed =
    providerId !== settings.providerId || model !== settings.model;
  const custom = textModelTargets.some((key) => bindings[key]);
  const canSave = providerId
    ? model && providers.some((p) => p.id === providerId) && (changed || custom)
    : settings.providerId;
  const options = useMemo(
    () =>
      featureModelOptions(providers, [settings, ...Object.values(bindings)]),
    [providers, settings, bindings],
  );
  const currentDefault = options.find(
    (item) =>
      item.providerId === settings.providerId && item.model === settings.model,
  );
  function save(target: Target, value: ChatModelBinding) {
    setAction(target);
    void onSave(target, value);
  }
  return (
    <section className="llm-default-form" aria-label="默认文本模型">
      <div className="model-default-layout">
        <div className="model-default-source">
          <h3>默认文本模型</h3>
          <fieldset disabled={busy} className="model-default-grid">
            <LlmBindingFields
              providers={providers}
              binding={binding}
              onChange={setBinding}
            />
          </fieldset>
          <Button
            type="button"
            className="w-full"
            disabled={busy || !canSave}
            onClick={() => save("global", { providerId, model })}
          >
            {saving && action === "global"
              ? "保存中…"
              : !providerId && settings.providerId
                ? "清除全局默认"
                : "设置全局默认"}
          </Button>
          {action === "global" && error && <FieldError>{error}</FieldError>}
          <p
            className="llm-hint wrap-anywhere"
            title={settings.model}
            role="status"
          >
            {settings.providerId
              ? "当前默认 · " + (currentDefault?.label ?? "原模型不可用")
              : "尚未设置默认模型"}
          </p>
          {providerId && custom && (
            <p className="llm-hint">
              设置后，所有自定义项都会恢复为「跟随默认」。
            </p>
          )}
        </div>
        <div className="min-w-0">
          <div className="model-targets-heading">
            <h3>功能模型</h3>
            <span className="text-xs text-muted-foreground">
              单独选择模型后自动保存
            </span>
          </div>
          <div className="model-targets">
            {textModelTargets.map((key) => (
              <div key={key} className="model-target">
                <span>{featureLabels[key]}</span>
                <FeatureModelPicker
                  name={featureLabels[key]}
                  inherit={
                    (!settings.providerId && sessionLabels[key]) || "跟随默认"
                  }
                  binding={bindings[key]}
                  options={options}
                  disabled={busy}
                  saving={saving && action === key}
                  onChange={(value) => save(key, value)}
                />
                {action === key && error && (
                  <FieldError className="col-span-full pb-2">
                    {error}
                  </FieldError>
                )}
              </div>
            ))}
          </div>
          <p className="llm-hint">
            侧边聊天和上下文压缩会把聊天记录发送给对应模型。
          </p>
        </div>
      </div>
    </section>
  );
}
