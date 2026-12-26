import { useState } from "react";
import { BookOpen, Brain, MessageCircleHeart, Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import type { useToolCatalog } from "./useChatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import PageLoading from "./PageLoading";
import SelectField from "./SelectField";
import type { MascotSettingsState } from "./useMascotSettings";

const intervals = [
  { value: 1, label: "每天最多一次" },
  { value: 3, label: "每 3 天最多一次" },
  { value: 7, label: "每 7 天最多一次" },
] as const;

export default function MascotMemoryPanel({
  visible,
  config,
  catalog,
  search,
  onOpenDiary,
}: {
  visible: boolean;
  config: MascotSettingsState;
  catalog: ReturnType<typeof useToolCatalog>;
  search: string;
  onOpenDiary: () => void;
}) {
  const [memoryDraft, setMemoryDraft] = useState<string>();
  const [topicDraft, setTopicDraft] = useState<string>();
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
      <PageLoading>正在读取记忆与感知…</PageLoading>
    );

  const memory = settings.mascotMemory ?? "";
  const topics = settings.careTopics?.join("\n") ?? "";
  const tuning = personalityTuning(
    settings.personality,
    settings.personalityOverrides,
  );
  const paused = !tuning.proactive
    ? `当前性格「${tuning.label}」已关闭主动搭话。`
    : config.providers && !config.smallTalkReady
      ? "请先在「个人设置 → 模型供应商 → 模型分配」中设置主动搭话模型。"
      : "";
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
      "Context",
      source.label,
      source.description,
    ),
  );
  const showMemory = matchesCatalog(
    search,
    "长期记忆",
    "Memory",
    "偏好 经历 多云日记",
    memory,
  );
  const showCare = matchesCatalog(
    search,
    "主动关心",
    "允许关注的话题",
    "频率",
    "登录问候 定时搭话",
    topics,
  );
  const draft = memoryDraft ?? memory;
  const topicText = topicDraft ?? topics;
  const changed = draft.trim() !== memory;
  const topicChanged = topicText.trim() !== topics;
  const careTopics = topicText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const topicError =
    careTopics.length > 10
      ? "最多设置 10 个话题。"
      : careTopics.some((topic) => topic.length > 24)
        ? "每个话题最多 24 个字符。"
        : "";
  return (
    <section aria-labelledby="memory-heading">
      <header className="ai-chat-catalog-heading">
        <h1 id="memory-heading">记忆与感知</h1>
        {saving && (
          <span className="ai-chat-catalog-message" role="status">
            正在保存…
          </span>
        )}
        <p>决定多云记住什么、搭话时可以参考哪些记录。开关和频率自动保存。</p>
        {config.saveError?.field === "memory" && (
          <p role="alert" className="ai-chat-catalog-error">
            {config.saveError.message}
          </p>
        )}
      </header>
      <ul className="ai-chat-catalog mascot-memory" aria-label="记忆与感知设置">
        {showMemory && (
          <ChatCatalogCard
            icon={<Brain aria-hidden="true" size={19} />}
            title={<h2>长期记忆</h2>}
            kind="Memory"
            footer={
              <>
                <Button variant="ghost" size="sm" onClick={onOpenDiary}>
                  <BookOpen aria-hidden="true" />
                  管理多云日记
                </Button>
                <Button
                  size="sm"
                  disabled={saving || !changed}
                  onClick={async () => {
                    if (await save({ mascotMemory: draft }, "memory"))
                      setMemoryDraft(undefined);
                  }}
                >
                  {changed
                    ? draft.trim()
                      ? "保存记忆"
                      : "确认遗忘"
                    : memory
                      ? "已保存"
                      : "保存记忆"}
                </Button>
              </>
            }
          >
            <div className="grid gap-3">
              <p>
                在多云对话和主动关心时参考你写下的偏好与经历。普通聊天不会读取。
              </p>
              <Field>
                <FieldLabel htmlFor="mascot-memory">
                  希望多云记住的事
                </FieldLabel>
                <Textarea
                  id="mascot-memory"
                  maxLength={1000}
                  disabled={saving}
                  className="min-h-32 max-h-64 resize-y"
                  placeholder="例如，我喜欢徒步，考试结束后想去旅行。"
                  value={draft}
                  onChange={(event) => setMemoryDraft(event.target.value)}
                />
                <div className="flex items-center justify-between text-xs">
                  <span>{draft.length} / 1000</span>
                  {draft && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      onClick={() => setMemoryDraft("")}
                    >
                      清空
                    </Button>
                  )}
                  {!draft && memory && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      onClick={() => setMemoryDraft(undefined)}
                    >
                      撤销
                    </Button>
                  )}
                </div>
              </Field>
              <p>
                多云对话还会参考已保存的多云日记。清空此处不会删除日记或聊天记录。
              </p>
            </div>
          </ChatCatalogCard>
        )}
        {filtered.length > 0 && (
          <ChatCatalogCard
            icon={<Radar aria-hidden="true" size={19} />}
            title={<h2>感知范围</h2>}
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
                        void save({ [field]: next }, "memory")
                      }
                    />
                  </Field>
                );
              })}
            </div>
          </ChatCatalogCard>
        )}
        {showCare && (
          <ChatCatalogCard
            icon={<MessageCircleHeart aria-hidden="true" size={19} />}
            title={<h2>主动关心</h2>}
            kind="AI"
            toggle={
              <Switch
                aria-label="允许主动关心"
                checked={!!settings.careEnabled}
                disabled={saving}
                onCheckedChange={(careEnabled) =>
                  void save({ careEnabled }, "memory")
                }
              />
            }
            footer={
              <Button
                size="sm"
                disabled={saving || !topicChanged || !!topicError}
                onClick={async () => {
                  if (await save({ careTopics }, "memory"))
                    setTopicDraft(undefined);
                }}
              >
                {!topicChanged && topics ? "已保存" : "保存话题"}
              </Button>
            }
          >
            <div className="grid gap-4">
              <p>
                开启后，多云在计划总览问候或定时搭话时，会决定关心你、聊点别的，或保持安静。到点提醒照常。
              </p>
              {paused && <p role="note">{paused}</p>}
              <Field>
                <FieldLabel htmlFor="care-interval">关心频率</FieldLabel>
                <SelectField
                  id="care-interval"
                  items={intervals}
                  value={settings.careIntervalDays ?? 1}
                  disabled={saving}
                  onValueChange={(careIntervalDays) =>
                    void save({ careIntervalDays }, "memory")
                  }
                />
                <FieldDescription>同一话题至少间隔 7 天。</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="care-topics">允许关注的话题</FieldLabel>
                <Textarea
                  id="care-topics"
                  aria-invalid={!!topicError}
                  className="max-h-52 resize-y"
                  placeholder={"旅行计划\n阅读进度"}
                  value={topicText}
                  disabled={saving}
                  onChange={(event) => setTopicDraft(event.target.value)}
                />
                {topicError && (
                  <span role="alert" className="text-destructive">
                    {topicError}
                  </span>
                )}
                <FieldDescription>
                  每行一个，最多 10 个，每个最多 24
                  个字符。留空由多云根据记录选择。
                </FieldDescription>
              </Field>
            </div>
          </ChatCatalogCard>
        )}
      </ul>
      {!showMemory && !filtered.length && !showCare && <ChatCatalogNoResults />}
    </section>
  );
}
