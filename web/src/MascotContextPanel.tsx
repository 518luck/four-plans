import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { productGuide, productPages } from "../../shared/productContext";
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
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";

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
                      {id === "docs" &&
                        productGuide.map((line) => <p key={line}>{line}</p>)}
                      {id === "skills" && (
                        <SkillSummary onUnauthorized={onUnauthorized} />
                      )}
                      {id === "runtime" && <RuntimePreview catalog={catalog} />}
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
      {!globals.length && <ChatCatalogNoResults />}
    </section>
  );
}
