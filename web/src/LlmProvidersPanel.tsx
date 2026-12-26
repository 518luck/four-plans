import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Field, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import SelectField from "./SelectField";
import CustomModelDialog from "./CustomModelDialog";
import { formatTokens } from "./chatContext";
import {
  DOUBAO_SPEECH_ID,
  modelKind,
  nativeSpeechApi,
  speechModels,
} from "../../shared/modelCatalog.mts";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  CircleHelp,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import providerIcons from "./provider-icons.svg";
import { modelWindow } from "../../shared/chatWindow.mts";
import {
  extraBodyError,
  providerHeaderError,
  sameLlmOrigin,
} from "../../shared/llmEndpoint.mts";
import {
  ApiError,
  deleteLlmProvider,
  fetchLlmModels,
  saveLlmProvider,
  testLlmProvider,
  type LlmProviderConfig,
  type LlmProviderHeader,
  type QuitAdviceModelOption,
  type QuitAdviceProtocol,
} from "./api";
import {
  LLM_PROTOCOL_LABELS,
  LLM_PROVIDERS,
  automaticHeaders,
  getTestModelOptions,
  isConfiguredProvider,
  matchesModel,
  mergeProviderModels,
  providerBilling,
  providerHeaderDraft,
  providerIcon,
  type LlmProviderPreset,
} from "./llmProviders";

type PendingAction = "models" | "test" | "save" | "delete";
type PanelProps = {
  kind: "text" | "speech";
  showDefaultModel: boolean;
  onTabChange: (tab: "text" | "speech" | "default") => void;
  children: ReactNode;
  providers: LlmProviderConfig[];
  onChange: (providers: LlmProviderConfig[]) => void;
  onPickVoice: (providerId: string) => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
};

export function ProviderIcon({ baseUrl }: { baseUrl: string }) {
  const [failed, setFailed] = useState(false);
  const icon = providerIcon(baseUrl);
  if (icon?.symbol)
    return (
      <svg className="size-4" aria-hidden="true">
        <use href={`${providerIcons}#${icon.symbol}`} />
      </svg>
    );
  if (!icon?.favicon || failed)
    return (
      <Globe className="size-4 text-muted-foreground" aria-hidden="true" />
    );
  return (
    <img
      src={icon.favicon}
      alt=""
      className="size-4 shrink-0 object-contain"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export default function LlmProvidersPanel({
  kind,
  showDefaultModel,
  onTabChange,
  children,
  providers,
  onChange,
  onPickVoice,
  onNotify,
  onUnauthorized,
}: PanelProps) {
  const [selection, setSelection] = useState<{
    providerId: string;
    testModelId?: string;
  } | null>(null);
  const selectedId = selection?.providerId;
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const savedById = new Map(
    providers.map((provider) => [provider.id, provider]),
  );
  const options = [
    ...providers,
    ...LLM_PROVIDERS.filter(({ id }) => !savedById.has(id)),
  ];
  const eligible = options.filter((provider) =>
    kind === "text"
      ? provider.id !== DOUBAO_SPEECH_ID
      : provider.protocol === "openai" &&
        (speechModels({
          ...provider,
          models: "hasApiKey" in provider ? provider.models : [],
        }).length ||
          ("hasApiKey" in provider &&
            !LLM_PROVIDERS.some((p) => p.id === provider.id))),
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
    <Tabs
      className="llm-provider-tabs gap-4"
      value={showDefaultModel ? "default" : kind}
      onValueChange={(tab) => {
        if (tab !== "text" && tab !== "speech" && tab !== "default") return;
        if (tab !== "default" && tab !== kind) {
          setSearch("");
          if (selectedId === "") setSelection(null);
        }
        onTabChange(tab);
      }}
    >
      <TabsList aria-label="模型设置">
        <TabsTrigger value="text" disabled={!!pending}>
          文本模型
        </TabsTrigger>
        <TabsTrigger value="speech" disabled={!!pending}>
          语音模型
        </TabsTrigger>
        <TabsTrigger value="default" disabled={!!pending}>
          模型分配
        </TabsTrigger>
      </TabsList>
      <TabsContent
        value={kind}
        className="llm-config-layout"
        keepMounted
        hidden={false}
      >
        <div className="settings-field-group llm-provider-picker">
          <div className="llm-provider-toolbar">
            <Input
              type="search"
              aria-label="搜索供应商"
              placeholder="搜索名称或 ID"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button
              variant="ghost"
              type="button"
              className="llm-provider-option llm-custom-provider"
              aria-pressed={!activeId}
              disabled={Boolean(pending)}
              onClick={() => setSelection({ providerId: "" })}
            >
              <Plus size={14} aria-hidden="true" /> 自定义
            </Button>
          </div>
          <div
            className="llm-provider-list"
            role="group"
            aria-label="模型供应商列表"
          >
            {visible.map(({ id, name, protocol, baseUrl }) => {
              const configured = savedById.get(id);
              const ready = configured && isConfiguredProvider(configured);
              const status = ready
                ? "已配置"
                : configured?.baseUrl
                  ? "未设置 API Key"
                  : "未设置模型 API 地址";
              return (
                <Button
                  variant="ghost"
                  key={id}
                  type="button"
                  className="llm-provider-option"
                  aria-pressed={activeId === id}
                  disabled={Boolean(pending)}
                  onClick={() => {
                    if (activeId !== id) setSelection({ providerId: id });
                  }}
                >
                  <span className="llm-provider-name">
                    <ProviderIcon key={baseUrl} baseUrl={baseUrl} />
                    <strong className="truncate" title={name}>
                      {name}
                    </strong>
                    {configured && (
                      <span
                        className={`llm-provider-status${ready ? " is-configured" : ""}`}
                        role="img"
                        aria-label={status}
                        title={status}
                      />
                    )}
                  </span>
                  <small>
                    {kind === "speech" && nativeSpeechApi({ id, baseUrl })
                      ? "原生语音"
                      : LLM_PROTOCOL_LABELS[protocol]}
                  </small>
                </Button>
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
          testModelId={selection?.testModelId}
          onSelectModel={(testModelId) =>
            setSelection({ providerId: activeId, testModelId })
          }
          pending={pending}
          setPending={setPending}
          onNotify={onNotify}
          onPickVoice={onPickVoice}
          onUnauthorized={onUnauthorized}
          onSaved={({ provider, providers: next }) => {
            setSelection({
              providerId: provider.id,
              testModelId: selection?.testModelId,
            });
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
            setSelection(preset ? { providerId: preset.id } : null);
            onChange(next);
          }}
        />
      </TabsContent>
      <TabsContent value="default" keepMounted hidden={false}>
        {children}
      </TabsContent>
    </Tabs>
  );
}

function advancedDraft(saved?: LlmProviderConfig) {
  return {
    ...providerHeaderDraft(saved),
    extraBody: JSON.stringify(saved?.extraBody, null, 2) ?? "",
  };
}

function readExtraBody(value: string): Record<string, unknown> | string {
  if (!value.trim()) return {};
  try {
    const body = JSON.parse(value);
    return extraBodyError(body) ?? body;
  } catch {
    return "额外请求体请填写有效的 JSON 对象";
  }
}

function createDraft(saved?: LlmProviderConfig, preset?: LlmProviderPreset) {
  const baseUrl = saved?.baseUrl ?? preset?.baseUrl ?? "";
  return {
    name: saved?.name ?? preset?.name ?? "",
    protocol: saved?.protocol ?? preset?.protocol ?? "openai",
    baseUrl,
    models:
      saved?.models ??
      preset?.models.map<QuitAdviceModelOption>((id) => ({ id })) ??
      [],
    apiKey: "",
    advanced: advancedDraft(saved),
    advancedOrigin: URL.parse(baseUrl)?.origin,
  };
}

function FieldHelp({ label, hint }: { label: string; hint: string }) {
  const hintId = useId();
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        type="button"
        aria-label={label}
        aria-describedby={open ? hintId : undefined}
        delay={200}
        closeOnClick={false}
        onClick={() => setOpen(!open)}
        className="inline-flex size-6 shrink-0 cursor-help! items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
      >
        <CircleHelp size={14} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent
        id={hintId}
        role="tooltip"
        className="max-w-[min(18rem,calc(100vw-2rem))] leading-relaxed"
      >
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

function ModelDetails({ model }: { model: QuitAdviceModelOption }) {
  const { contextWindow, catalogWindow, inputTokenLimit } = modelWindow(model);
  const windowTokens = contextWindow ?? inputTokenLimit;
  const { label, maxOutputTokens } = model;
  if (!label && !windowTokens && !maxOutputTokens) return null;

  return (
    <p className="llm-model-details" aria-live="polite">
      {label && <span>{label}</span>}
      {windowTokens !== undefined && (
        <span title={`${windowTokens.toLocaleString("zh-CN")} tokens`}>
          {catalogWindow ? "参考窗口" : contextWindow ? "上下文" : "最大输入"}{" "}
          {formatTokens(windowTokens)} tokens
        </span>
      )}
      {maxOutputTokens !== undefined && (
        <span title={`${maxOutputTokens.toLocaleString("zh-CN")} tokens`}>
          最大输出 {formatTokens(maxOutputTokens)} tokens
        </span>
      )}
    </p>
  );
}

function LlmProviderForm({
  kind,
  saved,
  preset,
  testModelId,
  onSelectModel,
  pending,
  setPending,
  onNotify,
  onPickVoice,
  onUnauthorized,
  onSaved,
  onDeleted,
}: Pick<PanelProps, "onNotify" | "onUnauthorized" | "onPickVoice"> & {
  kind: "text" | "speech";
  saved?: LlmProviderConfig;
  preset?: LlmProviderPreset;
  testModelId?: string;
  onSelectModel: (id: string) => void;
  pending: PendingAction | null;
  setPending: (action: PendingAction | null) => void;
  onSaved: (result: {
    provider: LlmProviderConfig;
    providers: LlmProviderConfig[];
  }) => void;
  onDeleted: (providers: LlmProviderConfig[]) => void;
}) {
  const [draft, setDraft] = useState(() => createDraft(saved, preset));
  const [modelSearch, setModelSearch] = useState({ text: "", speech: "" });
  const [speechId, setSpeechId] = useState("");
  const [customModel, setCustomModel] = useState<
    QuitAdviceModelOption | "new"
  >();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const catalog = {
    id: saved?.id ?? preset?.id ?? "",
    protocol: draft.protocol,
    baseUrl: draft.baseUrl.trim(),
    models: draft.models,
  };
  const nativeApi = kind === "speech" ? nativeSpeechApi(catalog) : undefined;
  const { textOptions, visibleTextOptions, testModel } = getTestModelOptions(
    draft.models,
    modelSearch.text,
    testModelId,
  );
  const textList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (testModelId)
      textList.current
        ?.querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [testModelId]);
  const speechOptions = speechModels(catalog);
  const modelQuery = modelSearch[kind].trim().toLowerCase();
  const visibleSpeechOptions = speechOptions.filter((m) =>
    matchesModel(m, modelQuery),
  );
  const hasModels = (kind === "text" ? textOptions : speechOptions).length > 0;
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
  const billing = providerBilling(preset, baseUrl);
  const savedBilling = saved && providerBilling(preset, saved.baseUrl);
  const subscription = billing?.subscribed ? preset?.subscription : undefined;
  const needsPlanKey = Boolean(
    saved?.hasApiKey &&
    preset?.subscription?.separateKey &&
    savedBilling?.subscribed !== billing?.subscribed,
  );
  // A connection test never changes the provider's saved preference.
  const providerDefault =
    saved && savedBilling?.value === billing?.value
      ? saved.defaultModel
      : (subscription?.models?.[0] ?? preset?.defaultModel);
  const defaultModel =
    textOptions.find(({ id }) => id === providerDefault)?.id ?? "";
  const apiKey = draft.apiKey.trim() || undefined;
  const sameOrigin = saved && sameLlmOrigin(saved.baseUrl, baseUrl);
  const origin = URL.parse(baseUrl)?.origin;
  const savedHeaders = sameOrigin ? saved.headers : undefined;
  // Returning to the saved origin restores its settings without exposing them to a different host.
  const changedOrigin = draft.advancedOrigin && draft.advancedOrigin !== origin;
  const advanced = changedOrigin
    ? advancedDraft(sameOrigin ? saved : undefined)
    : draft.advanced;
  const rows = advanced.headers;
  const defaults = automaticHeaders(catalog, kind);
  const previous = rows.map(({ name }) =>
    savedHeaders?.find(
      (header) => header.name.toLowerCase() === name.trim().toLowerCase(),
    ),
  );
  const customHeaders = rows.map(({ name, value }, index) => ({
    name: name.trim(),
    value: value || (previous[index] ? undefined : ""),
  }));
  const headers = [
    ...defaults.flatMap(
      ({ name }) => advanced.overrides.get(name.toLowerCase()) ?? [],
    ),
    ...customHeaders,
  ];
  const connection = {
    providerId: saved?.id,
    protocol: draft.protocol,
    baseUrl,
    apiKey,
    headers,
  };
  const reuseKey = saved?.hasApiKey && sameOrigin && !needsPlanKey;
  const canConnect = Boolean(baseUrl && (apiKey || reuseKey));

  function edit(input: Partial<typeof draft>) {
    setDraft({ ...draft, ...input });
  }

  function changeAddress(address: string) {
    const next = providerBilling(preset, address);
    if (
      kind !== "text" ||
      draft.protocol !== "openai" ||
      !preset?.subscription ||
      !next ||
      next.value === "custom"
    ) {
      edit({ baseUrl: address, models: [] });
      return;
    }
    if (next.value === billing?.value) {
      edit({ baseUrl: address });
      return;
    }
    const modelIds = next.subscribed
      ? (preset.subscription.models ?? preset.models)
      : preset.models;
    edit({
      baseUrl: address,
      models:
        saved && savedBilling?.value === next.value
          ? saved.models
          : modelIds.map((id) => ({ id })),
      apiKey:
        preset.subscription.separateKey || !sameLlmOrigin(baseUrl, address)
          ? ""
          : draft.apiKey,
    });
    setModelSearch({ ...modelSearch, text: "" });
  }

  function editAdvanced(input: Partial<typeof advanced>) {
    edit({ advanced: { ...advanced, ...input }, advancedOrigin: origin });
  }

  function changeOverride(name: string, value: string) {
    const overrides = new Map(advanced.overrides);
    const key = name.toLowerCase();
    if (value.trim()) overrides.set(key, { name, value });
    else overrides.delete(key);
    editAdvanced({ overrides });
  }

  async function run(
    action: PendingAction,
    perform: (extraBody: Record<string, unknown>) => Promise<void>,
  ) {
    const duplicate = defaults.find(({ name }) =>
      customHeaders.some(
        (row) => row.name.toLowerCase() === name.toLowerCase(),
      ),
    );
    const headerError =
      action !== "delete" &&
      (duplicate
        ? `请在「自动请求头」中修改 ${duplicate.name}，不要重复添加`
        : providerHeaderError(headers));
    const extraBody =
      headerError ||
      (action === "save" || action === "test"
        ? readExtraBody(advanced.extraBody)
        : {});
    if (typeof extraBody === "string") {
      setAdvancedOpen(true);
      onNotify(extraBody, true);
      return;
    }
    setPending(action);
    try {
      await perform(extraBody);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized();
      } else {
        toast.add({
          type: "error",
          title: {
            test: "连接失败",
            models: "拉取模型失败",
            save: "保存供应商失败",
            delete: "删除配置失败",
          }[action],
          description: (
            <span className="wrap-anywhere">
              {error instanceof Error ? error.message : "请稍后重试"}
            </span>
          ),
          timeout: 6500,
        });
      }
    } finally {
      setPending(null);
    }
  }

  async function refreshModels(action: "models" | "test") {
    const { models } = await fetchLlmModels(connection);
    const merged = mergeProviderModels(
      draft.models,
      models,
      action === "test" || kind === "speech",
      saved?.defaultModel,
    );
    edit({ models: merged });
    if (action === "models") setModelSearch({ ...modelSearch, [kind]: "" });
    const included = new Set(
      merged.filter((m) => modelKind(m) === kind).map((m) => m.id),
    );
    return models.filter((m) => included.has(m.id));
  }

  function handleRefresh() {
    void run("models", async () => {
      const models = await refreshModels("models");
      const modelType = kind === "speech" ? "语音" : "文本";
      if (models.length) {
        onNotify(`已拉取 ${models.length} 个${modelType}模型`);
      } else {
        toast.add({
          type: "info",
          title: `未返回${modelType}模型`,
          description:
            kind === "text"
              ? "点击「添加自定义模型」填写模型 ID。"
              : "可手动填写语音模型 ID。",
        });
      }
    });
  }

  function handleTest() {
    void run("test", async (extraBody) => {
      let model = testModel;
      let count = 0;
      let listError: string | undefined;
      try {
        const models = await refreshModels("test");
        model ??= models[0];
        count = models.length;
      } catch (error) {
        if (!model || (error instanceof ApiError && error.status === 401))
          throw error;
        listError = error instanceof Error ? error.message : "请稍后重试";
      }
      if (!model) throw new Error("未返回文本模型，请手动添加模型 ID。");
      const { reply } = await testLlmProvider({
        ...connection,
        extraBody,
        model: model.id,
      });
      toast.add({
        type: listError ? "warning" : "success",
        title: (
          <span className="flex flex-wrap items-baseline gap-x-2">
            连接成功
            {!listError && (
              <span className="text-xs font-normal text-muted-foreground">
                已拉取 {count} 个文本模型
              </span>
            )}
          </span>
        ),
        description: listError ? (
          <>
            {reply}
            <br />
            拉取模型失败：{listError}
          </>
        ) : (
          reply
        ),
      });
    });
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    void run("save", async (extraBody) => {
      const response = await saveLlmProvider({
        id: saved?.id ?? preset?.id,
        name: draft.name,
        protocol: draft.protocol,
        baseUrl,
        defaultModel,
        models: draft.models,
        apiKey,
        headers,
        extraBody,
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

  const form = (
    <form className="llm-connection-form" onSubmit={handleSave}>
      <fieldset
        className="settings-field-group llm-connection-fields"
        disabled={Boolean(pending)}
      >
        <div className="llm-provider-details">
          <Label>
            名称
            <Input
              value={draft.name}
              placeholder="为供应商命名"
              onChange={(event) => edit({ name: event.target.value })}
              required
            />
          </Label>
          {kind === "text" && draft.protocol === "openai" && billing && (
            <Field orientation="horizontal" className="llm-field-row">
              <span className="flex items-center">
                计费方式
                {subscription && (
                  <FieldHelp label="计费方式说明" hint={subscription.hint} />
                )}
              </span>
              <SelectField
                aria-label="计费方式"
                items={billing.items}
                value={billing.value}
                onValueChange={changeAddress}
              />
            </Field>
          )}
          <Label>
            接口协议
            <SelectField
              value={nativeApi ?? draft.protocol}
              disabled={kind === "speech"}
              items={[
                ...Object.entries(LLM_PROTOCOL_LABELS).map(
                  ([value, label]) => ({ value, label }),
                ),
                ...(nativeApi ? [{ value: nativeApi, label: "原生语音" }] : []),
              ]}
              onValueChange={(value) =>
                edit({ protocol: value as QuitAdviceProtocol, models: [] })
              }
            />
          </Label>
          <Label>
            模型 API 地址
            <Input
              type="url"
              value={draft.baseUrl}
              readOnly={catalog.id === DOUBAO_SPEECH_ID}
              placeholder="https://"
              onChange={(event) => changeAddress(event.target.value)}
              required
            />
          </Label>
          <Label>
            <span>
              API Key
              {reuseKey && (
                <span className="mt-1 block text-[10px] font-normal text-muted-foreground">
                  已存 {saved.apiKeyMasked}
                </span>
              )}
            </span>
            <Input
              className="llm-api-key-input"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={
                nativeApi === "doubao" || nativeApi === "qwen"
                  ? "llm-voice-key-hint"
                  : undefined
              }
              placeholder={reuseKey ? "留空保留已存 Key" : "输入 API Key"}
              required={needsPlanKey}
              value={draft.apiKey}
              onChange={(event) => edit({ apiKey: event.target.value })}
            />
            {saved?.hasApiKey && !reuseKey && (
              <small className="col-span-full text-left leading-normal">
                {needsPlanKey
                  ? "切换计费方式需填写对应的 API Key。"
                  : "服务地址已变更。请填写新地址的 API Key，留空保存会清除原密钥。"}
              </small>
            )}
          </Label>
          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
            <CollapsibleTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start border-0 px-0 text-[12.5px]"
                />
              }
            >
              高级设置
              <ChevronDown aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent className="-mx-1">
              <FieldGroup className="llm-advanced-fields gap-2 px-1 pt-2 pb-1">
                <div className="flex items-center text-[12.5px] font-medium">
                  自动请求头
                  <FieldHelp
                    label="自动请求头说明"
                    hint="按请求类型自动填写。输入新值可覆盖，清空或点击恢复按钮即可恢复默认。保存后生效。"
                  />
                </div>
                {defaults.map(({ name, value }) => {
                  const override = advanced.overrides.get(name.toLowerCase());
                  return (
                    <Field
                      key={name}
                      orientation="horizontal"
                      className="gap-2"
                    >
                      <span className="w-[min(44%,9rem)] shrink-0 text-xs wrap-anywhere">
                        {name}
                      </span>
                      <Input
                        className={
                          name === "User-Agent" ||
                          name === "Content-Type" ||
                          name === "anthropic-version"
                            ? "flex-1"
                            : "flex-1 llm-api-key-input"
                        }
                        aria-label={name}
                        placeholder={override ? "已自定义，值已隐藏" : value}
                        autoCapitalize="none"
                        spellCheck={false}
                        value={override?.value ?? ""}
                        onChange={(event) =>
                          changeOverride(name, event.target.value)
                        }
                      />
                      {override && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`恢复 ${name} 默认值`}
                          title={`恢复默认值 · ${value}`}
                          onClick={() => changeOverride(name, "")}
                        >
                          <RotateCcw aria-hidden="true" />
                        </Button>
                      )}
                    </Field>
                  );
                })}
                <Field orientation="horizontal" className="llm-field-row">
                  <span>自定义请求头</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="justify-self-start"
                    onClick={() =>
                      editAdvanced({ headers: [...rows, { name: "" }] })
                    }
                  >
                    <Plus data-icon="inline-start" aria-hidden="true" />
                    添加请求头
                  </Button>
                </Field>
                {rows.map(({ name, value }, index) => {
                  function update(header: LlmProviderHeader) {
                    editAdvanced({
                      headers: rows.map((row, i) =>
                        i === index ? header : row,
                      ),
                    });
                  }
                  return (
                    <Field
                      key={index}
                      orientation="horizontal"
                      className="gap-1.5"
                    >
                      <Input
                        className="flex-1"
                        aria-label={`请求头名称 ${index + 1}`}
                        placeholder="User-Agent"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={name}
                        onChange={(e) =>
                          update({ name: e.target.value, value })
                        }
                      />
                      <Input
                        className={
                          name.trim().toLowerCase() === "user-agent"
                            ? "flex-[1.3]"
                            : "flex-[1.3] llm-api-key-input"
                        }
                        aria-label={`请求头值 ${index + 1}`}
                        placeholder={previous[index] ? "留空保留" : "请求头值"}
                        autoCapitalize="none"
                        spellCheck={false}
                        value={value ?? previous[index]?.value ?? ""}
                        onChange={(e) =>
                          update({ name, value: e.target.value })
                        }
                      />
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`删除请求头 ${index + 1}`}
                        onClick={() =>
                          editAdvanced({
                            headers: rows.filter((_, i) => i !== index),
                          })
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </Field>
                  );
                })}
                {rows.length > 0 && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    自定义值会覆盖同名请求头。除 User-Agent
                    外，已保存的值不会显示。
                  </p>
                )}
                <Label>
                  <span className="self-start pt-3">额外请求体</span>
                  <Textarea
                    rows={4}
                    className="max-h-60 min-h-20 min-w-0 resize-y font-mono"
                    placeholder={'{\n  "prompt_cache_key": "${sessionId}"\n}'}
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby="llm-body-hint"
                    value={advanced.extraBody}
                    onChange={(e) =>
                      editAdvanced({ extraBody: e.target.value })
                    }
                  />
                </Label>
                <p
                  id="llm-body-hint"
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  填写 JSON 对象，请勿写入密钥。聊天时可用{" "}
                  <code>{"${sessionId}"}</code>，无会话时省略含此变量的字段。
                </p>
              </FieldGroup>
            </CollapsibleContent>
          </Collapsible>
          {changedOrigin &&
            !sameOrigin &&
            (draft.advanced.headers.length > 0 ||
              draft.advanced.overrides.size > 0 ||
              draft.advanced.extraBody) && (
              <small>服务地址已变更，原高级设置不会沿用。</small>
            )}
          {nativeApi === "doubao" && (
            <p className="llm-hint" id="llm-voice-key-hint">
              请填写豆包语音控制台的 API Key，并开通语音合成 3.0。
            </p>
          )}
          {nativeApi === "qwen" && (
            <p className="llm-hint" id="llm-voice-key-hint">
              语音合成使用百炼北京地域的 API Key。
            </p>
          )}
        </div>
        <div className="llm-model-panel">
          <div className="llm-provider-toolbar">
            <Input
              type="search"
              aria-label="搜索模型"
              placeholder="搜索模型名称或 ID"
              autoComplete="off"
              value={modelSearch[kind]}
              onChange={(event) =>
                setModelSearch({ ...modelSearch, [kind]: event.target.value })
              }
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                }
              }}
            />
            {!nativeApi && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  type="button"
                  disabled={!canConnect}
                  onClick={handleRefresh}
                >
                  <RefreshCw data-icon="inline-start" aria-hidden="true" />
                  {pending === "models" ? "拉取中…" : "拉取模型"}
                </Button>
                {kind === "text" && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCustomModel("new")}
                  >
                    <Plus data-icon="inline-start" aria-hidden="true" />
                    添加自定义模型
                  </Button>
                )}
              </div>
            )}
          </div>
          {kind === "text" && visibleTextOptions.length > 0 && (
            <div
              key={modelQuery}
              ref={textList}
              className="llm-model-options"
              role="group"
              aria-label="可选模型"
            >
              {visibleTextOptions.map(({ id }) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={testModel?.id === id ? "default" : "outline"}
                  className="llm-model-option"
                  aria-pressed={testModel?.id === id}
                  onClick={() => onSelectModel(id)}
                >
                  {id}
                </Button>
              ))}
            </div>
          )}
          {kind === "text" && testModel && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <ModelDetails model={testModel} />
              {testModel.custom && (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={() => setCustomModel(testModel)}
                >
                  编辑自定义模型
                </Button>
              )}
            </div>
          )}
          {kind === "speech" && visibleSpeechOptions.length > 0 && (
            <ul
              key={modelQuery}
              className="speech-model-list"
              aria-label="可用语音模型"
            >
              {visibleSpeechOptions.map((m) => (
                <li key={m.id}>
                  {m.id}
                  {m.label && <small>{m.label}</small>}
                  {!m.builtIn && (
                    <Button
                      variant="ghost"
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
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(kind === "text" ? visibleTextOptions : visibleSpeechOptions)
            .length === 0 && (
            <p className="llm-hint" role="status">
              {hasModels || modelQuery
                ? "没有匹配的模型"
                : kind === "text"
                  ? "拉取模型，或点击「添加自定义模型」。"
                  : "暂无可选模型"}
            </p>
          )}
          {kind === "speech" && (
            <>
              {catalog.id === "openai" && (
                <p className="llm-hint">
                  OpenAI 计划于 2027 年 1 月 6 日下线这三个内置语音模型。
                </p>
              )}
              <div className="llm-model-input">
                <div className="flex min-w-0 flex-[1_1_240px] items-center">
                  <Label htmlFor="llm-speech-model" className="shrink-0">
                    添加语音模型
                  </Label>
                  <FieldHelp
                    label="添加语音模型说明"
                    hint="保存供应商后，可在「助手配置 → 语音朗读」选择模型和音色并试听。"
                  />
                  <Input
                    id="llm-speech-model"
                    className="ml-1"
                    value={speechId}
                    placeholder="输入语音合成模型 ID"
                    onChange={(e) => setSpeechId(e.target.value)}
                  />
                </div>
                <Button
                  variant="outline"
                  type="button"
                  disabled={
                    !customId ||
                    /\s/u.test(customId) ||
                    customId === defaultModel ||
                    draft.models.some((m) => m.id === customId && m.custom) ||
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
                </Button>
              </div>
            </>
          )}
        </div>
        <div className="settings-reminder-actions">
          {kind === "text" && (
            <Button
              variant="outline"
              type="button"
              disabled={!canConnect || (!testModel && !!modelQuery)}
              onClick={handleTest}
            >
              {pending === "test" ? "测试中…" : "测试连通"}
            </Button>
          )}
          <Button
            type="submit"
            disabled={
              (kind === "speech" && Boolean(customId)) ||
              (needsPlanKey && !apiKey)
            }
          >
            {pending === "save" ? "保存中…" : "保存供应商"}
          </Button>
          {kind === "speech" &&
            saved &&
            isConfiguredProvider(saved) &&
            speechModels(saved).length > 0 && (
              <Button
                variant="outline"
                type="button"
                onClick={() => onPickVoice(saved.id)}
              >
                选择音色试听
              </Button>
            )}
          {saved && (
            <Button variant="destructive" type="button" onClick={handleDelete}>
              {pending === "delete" ? "删除中…" : "删除配置"}
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );

  return (
    <>
      {form}
      {customModel && (
        <CustomModelDialog
          model={customModel === "new" ? undefined : customModel}
          models={draft.models}
          onClose={() => setCustomModel(undefined)}
          onRemove={() => {
            edit({ models: draft.models.filter((m) => m !== customModel) });
            onSelectModel("");
            setCustomModel(undefined);
          }}
          onSave={(model) => {
            const models =
              customModel === "new"
                ? [...draft.models, model]
                : draft.models.map((m) => (m === customModel ? model : m));
            edit({ models });
            setModelSearch({ ...modelSearch, text: "" });
            onSelectModel(model.id);
            setCustomModel(undefined);
          }}
        />
      )}
    </>
  );
}
