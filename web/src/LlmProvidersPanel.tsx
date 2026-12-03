import {
  modelKind,
  speechModels,
  speechPresets,
} from "../../shared/modelCatalog.mts";
import { useState, type FormEvent } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { sameLlmOrigin } from "../../shared/llmEndpoint.mts";
import {
  ApiError,
  deleteLlmProvider,
  fetchLlmModels,
  saveLlmProvider,
  testLlmProvider,
  type LlmProviderConfig,
  type QuitAdviceModelOption,
  type QuitAdviceProtocol,
} from "./api";
import {
  LLM_PROTOCOL_LABELS,
  LLM_PROVIDERS,
  isConfiguredProvider,
  type LlmProviderPreset,
} from "./llmProviders";

type PendingAction = "models" | "test" | "save" | "delete";
type PanelProps = {
  kind: "text" | "speech";
  onKindChange: (kind: "text" | "speech") => void;
  providers: LlmProviderConfig[];
  onChange: (providers: LlmProviderConfig[]) => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
};

export default function LlmProvidersPanel({
  kind,
  onKindChange,
  providers,
  onChange,
  onNotify,
  onUnauthorized,
}: PanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const savedById = new Map(
    providers.map((provider) => [provider.id, provider]),
  );
  const options = [
    ...providers,
    ...LLM_PROVIDERS.filter(({ id }) => !savedById.has(id)),
  ];
  const eligible = options.filter(
    (provider) =>
      kind === "text" ||
      (provider.protocol === "openai" &&
        (speechPresets.some((p) => p.provider === provider.id) ||
          ("hasApiKey" in provider &&
            (speechModels(provider).length ||
              !LLM_PROVIDERS.some((p) => p.id === provider.id))))),
  );
  const activeId =
    selectedId === ""
      ? ""
      : (eligible.find((p) => p.id === selectedId)?.id ??
        eligible.find((p) => "hasApiKey" in p && isConfiguredProvider(p))?.id ??
        eligible[0]?.id ??
        "");
  const saved = savedById.get(activeId);
  const preset = LLM_PROVIDERS.find((item) => item.id === activeId);
  const query = search.trim().toLowerCase();
  const visible = eligible.filter(
    ({ id, name }) =>
      id.toLowerCase().includes(query) || name.toLowerCase().includes(query),
  );

  return (
    <>
      <div className="model-kind-switch" role="group" aria-label="模型类型">
        {(["text", "speech"] as const).map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={kind === type}
            disabled={Boolean(pending)}
            onClick={() => {
              onKindChange(type);
              setSearch("");
              if (selectedId === "") setSelectedId(null);
            }}
          >
            {type === "text" ? "文本模型" : "语音模型"}
          </button>
        ))}
      </div>
      <div className="llm-config-layout">
        <div className="settings-field-group llm-provider-picker">
          <div className="llm-provider-toolbar">
            <input
              type="search"
              aria-label="搜索供应商"
              placeholder="搜索名称或 ID"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <button
              type="button"
              className="llm-provider-option llm-custom-provider"
              aria-pressed={!activeId}
              disabled={Boolean(pending)}
              onClick={() => setSelectedId("")}
            >
              <Plus size={14} aria-hidden="true" /> 自定义
            </button>
          </div>
          <div
            className="llm-provider-list"
            role="group"
            aria-label="模型供应商列表"
          >
            {visible.map(({ id, name, protocol }) => {
              const configured = savedById.get(id);
              const ready = configured && isConfiguredProvider(configured);
              const status = ready
                ? "已配置"
                : configured?.baseUrl
                  ? "未设置 API Key"
                  : "未设置模型 API 地址";
              return (
                <button
                  key={id}
                  type="button"
                  className="llm-provider-option"
                  aria-pressed={activeId === id}
                  disabled={Boolean(pending)}
                  onClick={() => setSelectedId(id)}
                >
                  <span className="llm-provider-name">
                    <strong>{name}</strong>
                    {configured && (
                      <span
                        className={`llm-provider-status${ready ? " is-configured" : ""}`}
                        role="img"
                        aria-label={status}
                        title={status}
                      />
                    )}
                  </span>
                  <small>{LLM_PROTOCOL_LABELS[protocol]}</small>
                </button>
              );
            })}
            {!visible.length && (
              <p className="llm-hint" role="status">
                没有匹配的供应商
              </p>
            )}
          </div>
        </div>

        <LlmProviderForm
          key={activeId}
          kind={kind}
          saved={saved}
          preset={preset}
          pending={pending}
          setPending={setPending}
          onNotify={onNotify}
          onUnauthorized={onUnauthorized}
          onSaved={({ provider, providers: next }) => {
            setSelectedId(provider.id);
            if (
              query &&
              !provider.name.toLowerCase().includes(query) &&
              !provider.id.toLowerCase().includes(query)
            ) {
              setSearch("");
            }
            onChange(next);
          }}
          onDeleted={(next) => {
            setSelectedId(preset?.id ?? null);
            onChange(next);
          }}
        />
      </div>
    </>
  );
}

function createDraft(saved?: LlmProviderConfig, preset?: LlmProviderPreset) {
  return {
    name: saved?.name ?? preset?.name ?? "",
    protocol: saved?.protocol ?? preset?.protocol ?? "openai",
    baseUrl: saved?.baseUrl ?? preset?.baseUrl ?? "",
    defaultModel: saved?.defaultModel ?? preset?.defaultModel ?? "",
    models:
      saved?.models ??
      preset?.models.map<QuitAdviceModelOption>((id) => ({ id })) ??
      [],
    apiKey: "",
  };
}

function LlmProviderForm({
  kind,
  saved,
  preset,
  pending,
  setPending,
  onNotify,
  onUnauthorized,
  onSaved,
  onDeleted,
}: Pick<PanelProps, "onNotify" | "onUnauthorized"> & {
  kind: "text" | "speech";
  saved?: LlmProviderConfig;
  preset?: LlmProviderPreset;
  pending: PendingAction | null;
  setPending: (action: PendingAction | null) => void;
  onSaved: (result: {
    provider: LlmProviderConfig;
    providers: LlmProviderConfig[];
  }) => void;
  onDeleted: (providers: LlmProviderConfig[]) => void;
}) {
  const [draft, setDraft] = useState(() => createDraft(saved, preset));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [speechId, setSpeechId] = useState("");
  const catalog = {
    id: saved?.id ?? preset?.id ?? "",
    protocol: draft.protocol,
    models: draft.models,
  };
  const textOptions = draft.models.filter((m) => modelKind(m) === "text");
  const speechOptions = speechModels(catalog);
  const customId = speechId.trim();
  function addSpeech() {
    edit({
      models: [
        ...draft.models.filter((m) => m.id !== customId),
        { id: customId, kind: "speech" },
      ],
    });
    setSpeechId("");
  }
  const baseUrl = draft.baseUrl.trim();
  const defaultModel = draft.defaultModel.trim();
  const apiKey = draft.apiKey.trim() || undefined;
  const connection = {
    providerId: saved?.id,
    protocol: draft.protocol,
    baseUrl,
    apiKey,
  };
  const reuseKey = Boolean(
    saved?.hasApiKey && sameLlmOrigin(saved.baseUrl, baseUrl),
  );
  const canConnect = Boolean(baseUrl && (apiKey || reuseKey));

  function edit(input: Partial<typeof draft>) {
    setDraft({ ...draft, ...input });
    setResult(null);
  }

  async function run(action: PendingAction, perform: () => Promise<void>) {
    setPending(action);
    setResult(null);
    try {
      await perform();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized();
      } else {
        setResult({
          ok: false,
          text: error instanceof Error ? error.message : "操作失败，请重试",
        });
      }
    } finally {
      setPending(null);
    }
  }

  function refreshModels() {
    void run("models", async () => {
      const { models } = await fetchLlmModels(connection);
      const merged = new Map(
        draft.models
          .filter((m) => kind === "speech" || modelKind(m) === "speech")
          .map((m) => [m.id, m]),
      );
      for (const model of models) {
        // Keep a custom speech classification when the provider only returns IDs.
        if (merged.get(model.id)?.kind !== "speech")
          merged.set(model.id, model);
      }
      const firstText = [...merged.values()].find(
        (m) => modelKind(m) === "text",
      );
      edit({
        models: [...merged.values()],
        defaultModel:
          kind === "text" ? defaultModel || firstText?.id || "" : defaultModel,
      });
      const count = models.filter(
        (m) => modelKind(merged.get(m.id)!) === kind,
      ).length;
      setResult({
        ok: true,
        text: count
          ? `已拉取 ${count} 个${kind === "speech" ? "语音" : "文本"}模型`
          : "未返回这一类型的模型，可手动填写模型 ID。",
      });
    });
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    void run("save", async () => {
      const response = await saveLlmProvider({
        id: saved?.id ?? preset?.id,
        name: draft.name,
        protocol: draft.protocol,
        baseUrl,
        defaultModel,
        models: draft.models,
        apiKey,
      });
      setDraft(createDraft(response.provider));
      onSaved(response);
      onNotify("模型供应商已保存");
    });
  }

  function handleDelete() {
    if (!saved) return;
    void run("delete", async () => {
      const { providers } = await deleteLlmProvider(saved.id);
      setDraft(createDraft(undefined, preset));
      onDeleted(providers);
      onNotify("已删除供应商配置");
    });
  }

  return (
    <form className="llm-connection-form" onSubmit={handleSave}>
      <fieldset
        className="settings-field-group llm-connection-fields"
        disabled={Boolean(pending)}
      >
        <label>
          名称
          <input
            value={draft.name}
            placeholder="为供应商命名"
            onChange={(event) => edit({ name: event.target.value })}
            required
          />
        </label>
        <label>
          接口协议
          <select
            value={draft.protocol}
            disabled={kind === "speech"}
            onChange={(event) =>
              edit({
                protocol: event.target.value as QuitAdviceProtocol,
                models: [],
              })
            }
          >
            {Object.entries(LLM_PROTOCOL_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          模型 API 地址
          <input
            type="url"
            value={draft.baseUrl}
            placeholder="https://"
            onChange={(event) =>
              edit({ baseUrl: event.target.value, models: [] })
            }
            required
          />
        </label>
        <label>
          <span>
            API Key{" "}
            {reuseKey && (
              <span className="optional">已存 {saved?.apiKeyMasked}</span>
            )}
          </span>
          <input
            type="password"
            autoComplete="off"
            placeholder={reuseKey ? "留空保留已存 Key" : "输入 API Key"}
            value={draft.apiKey}
            onChange={(event) => edit({ apiKey: event.target.value })}
          />
          {saved?.hasApiKey && !reuseKey && (
            <small>
              服务地址已变更。请填写新地址的 API Key，留空保存会清除原密钥。
            </small>
          )}
        </label>
        {kind === "text" ? (
          <div>
            <div className="llm-model-input">
              <label>
                默认文本模型
                <input
                  placeholder="输入模型 ID"
                  value={draft.defaultModel}
                  onChange={(event) =>
                    edit({ defaultModel: event.target.value })
                  }
                />
              </label>
              <button
                type="button"
                className="button secondary"
                disabled={!canConnect}
                onClick={refreshModels}
              >
                <RefreshCw size={13} aria-hidden="true" />
                {pending === "models" ? "拉取中…" : "拉取模型"}
              </button>
            </div>
            {textOptions.length > 0 && (
              <div
                className="llm-model-options"
                role="group"
                aria-label="可选模型"
              >
                {textOptions.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className="llm-model-option"
                    aria-pressed={defaultModel === id}
                    title={id}
                    onClick={() => edit({ defaultModel: id })}
                  >
                    {id}
                    {label && <small>{label}</small>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="speech-provider-label">
              <strong>可用语音模型</strong>
              <button
                className="button secondary small"
                type="button"
                disabled={!canConnect}
                onClick={refreshModels}
              >
                <RefreshCw size={13} aria-hidden="true" />{" "}
                {pending === "models" ? "拉取中…" : "拉取模型"}
              </button>
            </div>
            {speechOptions.length > 0 && (
              <ul className="speech-model-list" aria-label="可用语音模型">
                {speechOptions.map((m) => (
                  <li key={m.id}>
                    {m.id}
                    {!speechPresets.some(
                      (p) => p.provider === catalog.id && p.id === m.id,
                    ) && (
                      <button
                        type="button"
                        aria-label={`移除 ${m.id}`}
                        onClick={() =>
                          edit({
                            models: draft.models.filter(
                              (item) => item.id !== m.id,
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {catalog.id === "openai" && (
              <p className="llm-hint">
                OpenAI 计划于 2027 年 1 月 6 日下线这三个内置语音模型。
              </p>
            )}
            <div className="llm-model-input">
              <label>
                添加语音模型
                <input
                  value={speechId}
                  placeholder="输入语音合成模型 ID"
                  onChange={(e) => setSpeechId(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="button secondary"
                disabled={
                  !customId ||
                  /\s/u.test(customId) ||
                  customId === defaultModel ||
                  modelKind(
                    draft.models.find((m) => m.id === customId) ?? {
                      id: customId,
                    },
                  ) === "other" ||
                  speechOptions.some((m) => m.id === customId)
                }
                onClick={addSpeech}
              >
                添加模型
              </button>
            </div>
            <p className="llm-hint">
              保存供应商后，可在「玩偶设置 → 语音朗读」选择模型和音色并试听。
            </p>
          </div>
        )}
        <div className="settings-reminder-actions">
          {kind === "text" && (
            <button
              type="button"
              className="button secondary"
              disabled={!canConnect || !defaultModel}
              onClick={() =>
                void run("test", async () => {
                  const { reply } = await testLlmProvider({
                    ...connection,
                    model: defaultModel,
                  });
                  setResult({ ok: true, text: `连接成功。模型回复：${reply}` });
                })
              }
            >
              {pending === "test" ? "测试中…" : "测试连通"}
            </button>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={kind === "speech" && Boolean(customId)}
          >
            {pending === "save" ? "保存中…" : "保存供应商"}
          </button>
          {saved && (
            <button
              type="button"
              className="button secondary"
              onClick={handleDelete}
            >
              {pending === "delete" ? "删除中…" : "删除配置"}
            </button>
          )}
        </div>
        {result && (
          <p
            className={`reminder-test-status ${result.ok ? "success" : "error"}`}
            role={result.ok ? "status" : "alert"}
          >
            {result.text}
          </p>
        )}
      </fieldset>
    </form>
  );
}
