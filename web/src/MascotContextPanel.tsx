import { ChevronDown, Radar, SlidersHorizontal } from "lucide-react";
import { productGuide, productPages } from "../../shared/productContext";
import { beijingDate } from "../../shared/planDates.mts";
import { beijingTime } from "../../shared/chatSchedule.mts";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { listAiChatSkills } from "./api";
import { useChatCatalog, type useToolCatalog } from "./useChatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import PageLoading from "./PageLoading";
import type { MascotSettingsState } from "./useMascotSettings";

const globalEntries = [
  {
    id: "docs",
    label: "产品文档",
    description: "四格计划的功能说明、操作步骤和设置入口。",
  },
  {
    id: "skills",
    label: "Skills · 技能",
    description: "沿用「插件 → 技能」中启用的技能，按需读取。",
  },
  {
    id: "runtime",
    label: "Runtime Context · 运行时上下文",
    description: "提问时所在的页面、北京时间和本轮可用的操作。",
  },
] as const;

function SkillSummary({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { items, loadError, retry } = useChatCatalog(
    true,
    listAiChatSkills,
    onUnauthorized,
  );
  if (loadError)
    return (
      <div role="alert">
        {loadError}{" "}
        <Button variant="outline" size="sm" onClick={retry}>
          重试
        </Button>
      </div>
    );
  if (!items) return <p role="status">正在读取技能…</p>;
  const enabled = items.filter((skill) => skill.enabled);
  return (
    <>
      <p>
        {enabled.length
          ? `已启用的个人技能（${enabled.length}）`
          : "尚未启用个人技能。"}
      </p>
      {enabled.length > 0 && (
        <ul className="grid list-disc gap-1 pl-5">
          {enabled.map(({ name }) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      )}
      <p>多云先查看技能名称和用途，需要时再读取步骤。技能不会增加工具权限。</p>
    </>
  );
}

function RuntimePreview({ enabledTools }: { enabledTools?: number }) {
  const now = new Date();
  return (
    <>
      <p>当前页面　{productPages.context}</p>
      <p>
        预览时间　{beijingDate(now)} {beijingTime(now)}（北京）
      </p>
      <p>
        结合上下文提问时，系统会附上当前页面名称和北京时间。页面正文不随这项信息发送。
      </p>
      {enabledTools !== undefined && (
        <p>
          已开启 {enabledTools}{" "}
          项内置工具。每轮可用的工具还取决于对话设置和模型支持。
        </p>
      )}
    </>
  );
}

export default function MascotContextPanel({
  visible,
  config,
  catalog,
  search,
  onTabChange,
  onUnauthorized,
}: {
  visible: boolean;
  config: MascotSettingsState;
  catalog: ReturnType<typeof useToolCatalog>;
  search: string;
  onTabChange: (tab: "skills" | "tools") => void;
  onUnauthorized: () => void;
}) {
  const { settings, saving, save } = config;
  if (!visible) return null;
  if (!settings)
    return config.settingsLoadError ? (
      <p role="alert">
        {config.settingsLoadError}{" "}
        <Button variant="outline" size="sm" onClick={config.reload}>
          重试
        </Button>
      </p>
    ) : (
      <PageLoading>正在读取感知范围…</PageLoading>
    );

  const planAccess = catalog.items?.some(
    (tool) => tool.name === "read_plans" && tool.mode === "on_demand",
  );
  const planHint = planAccess
    ? ""
    : catalog.items
      ? "需先在「工具」中开启「查看近期计划」。"
      : "正在读取计划权限…";
  const sources = [
    {
      field: "careDiary",
      label: "多云日记",
      description: "近 7 天的正文或自动便签，最多 3 篇。",
      checked: settings.careDiary !== false,
    },
    {
      field: "carePlans",
      label: "普通计划",
      description: "近 60 天开始的未完成计划标题和截止日，最多 6 项。",
      hint: planHint,
      checked: !!settings.carePlans,
    },
    {
      field: "careRecurring",
      label: "持久计划",
      description: "进行中的目标和近 7 天打卡进度，最多 6 项。",
      hint: planHint,
      checked: !!settings.careRecurring,
    },
    {
      field: "carePersonalDiary",
      label: "我的日记",
      description: "近 7 天最多 3 篇个人日记，每篇前 240 个字符。",
      hint: settings.personalDiaryAccess
        ? ""
        : "需先在「助手配置」中允许查阅「我的日记」。",
      checked: !!settings.carePersonalDiary,
    },
  ] as const;
  const filtered = sources.filter((source) =>
    matchesCatalog(
      search,
      "感知范围",
      "记录来源",
      "Context",
      source.label,
      source.description,
    ),
  );
  const globals = globalEntries.filter((entry) =>
    matchesCatalog(
      search,
      "感知范围",
      "全局配置",
      "Global",
      entry.id,
      entry.label,
      entry.description,
    ),
  );
  return (
    <section aria-labelledby="context-heading">
      <header className="ai-chat-catalog-heading">
        <h1 id="context-heading">感知范围</h1>
        {saving && (
          <span className="ai-chat-catalog-message" role="status">
            正在保存…
          </span>
        )}
        <p>选择多云可以参考的个人记录，查看对话中可用的产品信息和技能。</p>
        {config.saveError?.field === "context" && (
          <p role="alert" className="ai-chat-catalog-error">
            {config.saveError.message}
          </p>
        )}
      </header>
      <ul className="ai-chat-catalog mascot-context" aria-label="感知范围设置">
        {filtered.length > 0 && (
          <ChatCatalogCard
            icon={<Radar aria-hidden="true" size={19} />}
            title={<h2>记录来源</h2>}
            kind="Context"
          >
            <div className="grid gap-4">
              <p>
                登录问候和主动关心时，多云会把允许参考的记录发给所选模型。开关自动保存。
              </p>
              {catalog.loadError && (
                <div role="alert">
                  {catalog.loadError}{" "}
                  <Button variant="outline" size="sm" onClick={catalog.retry}>
                    重试
                  </Button>
                </div>
              )}
              {filtered.map((source) => {
                const { field, label, description, checked } = source;
                const hint = "hint" in source && source.hint;
                return (
                  <Field key={field} orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={field}>{label}</FieldLabel>
                      <FieldDescription>{hint || description}</FieldDescription>
                    </FieldContent>
                    <Switch
                      id={field}
                      disabled={saving || (!!hint && !checked)}
                      checked={checked}
                      onCheckedChange={(next) =>
                        void save({ [field]: next }, "context")
                      }
                    />
                  </Field>
                );
              })}
            </div>
          </ChatCatalogCard>
        )}
        {globals.length > 0 && (
          <ChatCatalogCard
            icon={<SlidersHorizontal aria-hidden="true" size={19} />}
            title={<h2>全局配置</h2>}
            kind="Global"
          >
            <div className="mascot-global">
              <p>
                多云可以结合产品说明、已启用的技能和当前页面，回答问题并协助操作。
              </p>
              {globals.map(({ id, label, description }) => (
                <Collapsible key={id}>
                  <CollapsibleTrigger className="flex w-full items-start justify-between gap-3 rounded-md text-left">
                    <span className="grid min-w-0 gap-1">
                      <span className="font-medium leading-snug">{label}</span>
                      <span className="text-[13px] leading-[1.6] text-muted-foreground">
                        {description}
                      </span>
                    </span>
                    <ChevronDown
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="mt-2 grid gap-2 rounded-lg bg-background p-3 text-[13px] wrap-anywhere">
                      {id === "docs" &&
                        productGuide.map((line) => <p key={line}>{line}</p>)}
                      {id === "skills" && (
                        <SkillSummary onUnauthorized={onUnauthorized} />
                      )}
                      {id === "runtime" && (
                        <RuntimePreview
                          enabledTools={
                            catalog.items?.filter((t) => t.mode === "on_demand")
                              .length
                          }
                        />
                      )}
                      {id !== "docs" && (
                        <Button
                          className="justify-self-start"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onTabChange(id === "skills" ? "skills" : "tools")
                          }
                        >
                          {id === "skills" ? "管理技能" : "查看工具"}
                        </Button>
                      )}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </div>
          </ChatCatalogCard>
        )}
      </ul>
      {!filtered.length && !globals.length && <ChatCatalogNoResults />}
    </section>
  );
}
