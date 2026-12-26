import { Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import type { useToolCatalog } from "./useChatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import PageLoading from "./PageLoading";
import type { MascotSettingsState } from "./useMascotSettings";

export default function MascotContextPanel({
  visible,
  config,
  catalog,
  search,
}: {
  visible: boolean;
  config: MascotSettingsState;
  catalog: ReturnType<typeof useToolCatalog>;
  search: string;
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
      description:
        "登录问候和主动关心均可参考近 7 天的正文或自动便签，最多 3 篇。",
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
  return (
    <section aria-labelledby="context-heading">
      <header className="ai-chat-catalog-heading">
        <h1 id="context-heading">感知范围</h1>
        {saving && (
          <span className="ai-chat-catalog-message" role="status">
            正在保存…
          </span>
        )}
        <p>选择多云在登录问候和主动关心时可以参考的记录。开关自动保存。</p>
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
                多云会把你允许参考的记录发给所选模型。主动关心不会自动写入长期记忆。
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
      </ul>
      {!filtered.length && <ChatCatalogNoResults />}
    </section>
  );
}
