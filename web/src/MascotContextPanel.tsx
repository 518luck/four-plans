import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { productPages } from "../../shared/productContext";
import { officeSkills, productSkillName } from "../../shared/systemSkills";
import { beijingDate } from "../../shared/planDates.mts";
import { beijingTime } from "../../shared/chatSchedule.mts";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { listAiChatSkills } from "./api";
import { useChatCatalog, type useToolCatalog } from "./useChatCatalog";
import {
  ChatCatalogCard,
  ChatCatalogKind,
  ChatCatalogNoResults,
} from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import ChatMarkdown from "./ChatMarkdown";
import { productManual } from "./productManual";
import SelectField from "./SelectField";

const globalEntries = [
  {
    id: "system",
    label: "系统 Skills",
    description: "四格计划产品知识库和内置办公技能。",
    keywords: [
      "系统技能",
      "System Skills",
      "产品文档",
      "产品手册",
      productSkillName,
      ...officeSkills.flatMap(({ name, description }) => [name, description]),
    ],
  },
  {
    id: "skills",
    label: "用户 Skills",
    description: "按需读取你在「插件 → 技能」中启用的个人技能。",
    keywords: ["用户技能", "个人技能", "User Skills"],
  },
  {
    id: "runtime",
    label: "Runtime Context · 运行时上下文",
    description: "提问时所在的页面、北京时间和本轮可用的操作。",
    keywords: [],
  },
] as const;

function ProductManual() {
  const [index, setIndex] = useState(0);
  const topic = productManual[index];
  return (
    <div className="mt-2 grid min-w-0 gap-2">
      <SelectField
        aria-label="产品手册主题"
        size="sm"
        className="max-w-sm"
        items={productManual.map(({ title }, value) => ({
          label: title,
          value,
        }))}
        value={index}
        onValueChange={setIndex}
      />
      <article
        key={topic.path}
        aria-label={topic.title}
        tabIndex={0}
        className="max-h-[min(40dvh,360px)] min-w-0 overflow-auto rounded-md bg-card p-3 leading-relaxed text-foreground"
      >
        <ChatMarkdown text={topic.markdown} />
      </article>
    </div>
  );
}

function SystemSkills() {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="font-medium text-foreground">
          四格计划产品知识库
        </strong>
        <ChatCatalogKind kind={productSkillName} />
        <span className="text-xs">内置只读</span>
      </div>
      <p>
        开启上下文后，支持工具调用的模型可以在普通聊天和多云对话中查阅功能说明与操作步骤。查阅手册不会读取个人记录。
      </p>
      <Collapsible>
        <CollapsibleTrigger className="flex items-center gap-1 rounded-md py-1 font-medium">
          查看产品手册
          <ChevronDown aria-hidden="true" className="size-4" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ProductManual />
        </CollapsibleContent>
      </Collapsible>
      <div className="grid gap-2 border-t border-border pt-3">
        <strong className="font-medium text-foreground">内置办公技能</strong>
        <p>仅在已配置沙盒、模型支持工具调用的普通聊天中按需使用。</p>
        <ul className="grid gap-2">
          {officeSkills.map(({ name, description }) => (
            <li key={name} className="flex flex-wrap items-center gap-2">
              <ChatCatalogKind kind={name} />
              {description}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function UserSkills({ onUnauthorized }: { onUnauthorized: () => void }) {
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

type ToolCatalog = ReturnType<typeof useToolCatalog>;

function RuntimePreview({ catalog }: { catalog: ToolCatalog }) {
  const enabledTools = catalog.items?.filter(
    (t) => t.mode === "on_demand",
  ).length;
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
      {catalog.loadError && (
        <div role="alert">
          {catalog.loadError}{" "}
          <Button variant="outline" size="sm" onClick={catalog.retry}>
            重试
          </Button>
        </div>
      )}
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
  catalog,
  search,
  onTabChange,
  onUnauthorized,
}: {
  visible: boolean;
  catalog: ToolCatalog;
  search: string;
  onTabChange: (tab: "skills" | "tools") => void;
  onUnauthorized: () => void;
}) {
  if (!visible) return null;
  const globals = globalEntries.filter((entry) =>
    matchesCatalog(
      search,
      "感知范围",
      "全局配置",
      "Global",
      entry.id,
      entry.label,
      entry.description,
      ...entry.keywords,
    ),
  );
  return (
    <section aria-labelledby="context-heading">
      <header className="ai-chat-catalog-heading">
        <h1 id="context-heading">感知范围</h1>
        <p>查看多云在对话中可以参考的产品信息、技能和页面信息。</p>
      </header>
      <ul className="ai-chat-catalog" aria-label="感知范围设置">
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
                      {id === "system" && <SystemSkills />}
                      {id === "skills" && (
                        <UserSkills onUnauthorized={onUnauthorized} />
                      )}
                      {id === "runtime" && <RuntimePreview catalog={catalog} />}
                      {id !== "system" && (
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
      {!globals.length && <ChatCatalogNoResults />}
    </section>
  );
}
