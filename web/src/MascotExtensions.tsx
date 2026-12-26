import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import {
  BookLock,
  BookOpen,
  Brain,
  ChevronRight,
  MessageCircleHeart,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import { ChatCatalogCard } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import Modal from "./Modal";
import SelectField from "./SelectField";
import type { MascotSettingsState } from "./useMascotSettings";

const intervals = [
  { value: 1, label: "每天最多一次" },
  { value: 3, label: "每 3 天最多一次" },
  { value: 7, label: "每 7 天最多一次" },
] as const;

const titles = { memory: "长期记忆", care: "主动关心" };
const memoryDescription =
  "在多云对话和主动关心时参考你写下的偏好与经历。普通聊天不会读取。";
const careDescription =
  "开启后，多云在计划总览问候或定时搭话时，会决定关心你、聊点别的，或保持安静。到点提醒照常。";
export const mascotExtensions = {
  memory: { title: titles.memory, description: memoryDescription },
  care: { title: titles.care, description: careDescription },
};

export function matchesMascotExtensions(
  search: string,
  settings: MascotSettingsState["settings"],
) {
  return {
    memory: matchesCatalog(
      search,
      titles.memory,
      "Memory",
      "偏好 经历",
      settings?.mascotMemory ?? "",
    ),
    care: matchesCatalog(
      search,
      titles.care,
      "AI",
      "允许关注的话题",
      "关心频率",
      "登录问候 定时搭话",
      settings?.careTopics?.join("\n") ?? "",
    ),
  };
}

function SettingsStatus({ config }: { config: MascotSettingsState }) {
  const { settingsLoadError } = config;
  return (
    <li className="ai-chat-catalog-message self-center">
      {settingsLoadError ? (
        <div role="alert">
          {settingsLoadError}{" "}
          <Button variant="outline" size="sm" onClick={config.reload}>
            重试
          </Button>
        </div>
      ) : (
        <span role="status">正在读取助手设置…</span>
      )}
    </li>
  );
}

export const diaryExtensions = [
  {
    field: "careDiary",
    label: "多云日记",
    Icon: BookOpen,
    description:
      "登录问候和主动关心时，将近 7 天的正文或自动便签发给所选模型，最多 3 篇，每篇取前 240 个字符。",
  },
  {
    field: "carePersonalDiary",
    label: "我的日记",
    Icon: BookLock,
    description:
      "仅在主动关心时，将近 7 天的个人日记发给所选模型，最多 3 篇，每篇取前 240 个字符。",
  },
] as const;

export function matchingDiaryExtensions(search: string) {
  return diaryExtensions.filter(({ label, description }) =>
    matchesCatalog(search, "Context", "记录来源", label, description),
  );
}

export function DiaryExtensions({
  entries,
  config,
}: {
  entries: ReturnType<typeof matchingDiaryExtensions>;
  config: MascotSettingsState;
}) {
  const { settings, saving, save, saveError } = config;
  if (!entries.length) return null;
  if (!settings) return <SettingsStatus config={config} />;
  return entries.map(({ field, label, description, Icon }) => {
    const personal = field === "carePersonalDiary";
    const checked = personal
      ? !!settings.carePersonalDiary
      : settings.careDiary !== false;
    const needsAccess = personal && !settings.personalDiaryAccess;
    return (
      <ChatCatalogCard
        key={field}
        icon={<Icon size={19} aria-hidden="true" />}
        title={<h3>{label}</h3>}
        kind="Context"
        toggle={
          <Switch
            id={field}
            aria-label={label}
            aria-describedby={`${field}-description`}
            disabled={saving || (needsAccess && !checked)}
            checked={checked}
            onCheckedChange={(next) => void save({ [field]: next }, field)}
          />
        }
      >
        <div id={`${field}-description`}>
          <p>{description}</p>
          {needsAccess && (
            <div className="mt-2" role="note">
              需先在「助手配置」中允许查阅「我的日记」。
            </div>
          )}
        </div>
        {saveError?.field === field && (
          <div role="alert" className="ai-chat-catalog-error">
            {saveError.message}
          </div>
        )}
      </ChatCatalogCard>
    );
  });
}

export default function MascotExtensions({
  config,
  matches,
  onOpenDiary,
}: {
  config: MascotSettingsState;
  matches: ReturnType<typeof matchesMascotExtensions>;
  onOpenDiary: () => void;
}) {
  const [editor, setEditor] = useState<keyof typeof titles>();
  const [revertingCare, setRevertingCare] = useState(false);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (!revertingCare) return;
    const timer = window.setTimeout(() => setRevertingCare(false), 180);
    return () => window.clearTimeout(timer);
  }, [revertingCare]);
  const { settings, saving, save, saveError } = config;
  if (!matches.memory && !matches.care) return null;
  if (!settings) return <SettingsStatus config={config} />;

  const tuning = personalityTuning(
    settings.personality,
    settings.personalityOverrides,
  );
  const paused = tuning.proactive
    ? ""
    : `当前性格「${tuning.label}」已关闭主动搭话。`;
  const interval = settings.careIntervalDays ?? 1;
  const loadingProviders = !config.providers && !config.providerLoadError;

  function toggleCare(careEnabled: boolean) {
    if (careEnabled && !config.smallTalkReady) {
      if (!reducedMotion) setRevertingCare(true);
      toast.add({
        type: config.providerLoadError ? "error" : "warning",
        title: config.providerLoadError || "没有可用的主动搭话模型",
        description: config.providerLoadError
          ? undefined
          : "请在「个人设置 → 模型供应商 → 模型分配」中为「主动搭话与关心」选择模型。",
      });
      return;
    }
    void save({ careEnabled }, "care");
  }

  function trigger(field: keyof typeof titles) {
    return (
      <Button
        type="button"
        variant="link"
        className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
        aria-label={`扩展详情：${titles[field]}`}
        aria-haspopup="dialog"
        onClick={() => setEditor(field)}
      />
    );
  }

  const close = () => setEditor(undefined);

  return (
    <>
      {matches.memory && (
        <ChatCatalogCard
          icon={<Brain aria-hidden="true" size={19} />}
          title={<h3>{titles.memory}</h3>}
          kind="Memory"
          trigger={trigger("memory")}
          toggle={
            <Badge variant="secondary">
              {settings.mascotMemory ? "已填写" : "未填写"}
              <ChevronRight data-icon="inline-end" aria-hidden="true" />
            </Badge>
          }
        >
          <p>{memoryDescription}</p>
        </ChatCatalogCard>
      )}
      {matches.care && (
        <ChatCatalogCard
          icon={<MessageCircleHeart aria-hidden="true" size={19} />}
          title={<h3>{titles.care}</h3>}
          kind="AI"
          trigger={trigger("care")}
          toggle={
            <Switch
              aria-label="允许主动关心"
              checked={!!settings.careEnabled || revertingCare}
              readOnly={revertingCare}
              disabled={saving || (!settings.careEnabled && loadingProviders)}
              onCheckedChange={toggleCare}
            />
          }
        >
          <p>{careDescription}</p>
          <div className="mt-2 flex items-center gap-1 text-xs">
            {intervals.find(({ value }) => value === interval)?.label} ·
            {settings.careTopics?.length
              ? ` ${settings.careTopics.length} 个话题`
              : " 由多云选择话题"}
            <ChevronRight aria-hidden="true" size={12} />
          </div>
          {paused && (
            <div role="note" className="mt-2">
              {paused}
            </div>
          )}
          {!editor && saveError?.field === "care" && (
            <div className="ai-chat-catalog-error" role="alert">
              {saveError.message}
            </div>
          )}
        </ChatCatalogCard>
      )}
      {editor && (
        <Modal
          title={titles[editor]}
          onClose={() => {
            if (saving) return;
            if (saveError?.field === editor) config.clearSaveError();
            close();
          }}
        >
          {editor === "memory" ? (
            <MemoryEditor
              config={config}
              onOpenDiary={onOpenDiary}
              onSaved={close}
            />
          ) : (
            <CareEditor config={config} paused={paused} onSaved={close} />
          )}
        </Modal>
      )}
    </>
  );
}

type EditorProps = {
  config: MascotSettingsState;
  onSaved: () => void;
};

function MemoryEditor({
  config,
  onOpenDiary,
  onSaved,
}: EditorProps & { onOpenDiary: () => void }) {
  const { settings, saving, save, saveError } = config;
  const memory = settings?.mascotMemory ?? "";
  const [draft, setDraft] = useState(memory);
  return (
    <div className="editor-form">
      <Field>
        <FieldLabel htmlFor="mascot-memory">希望多云记住的事</FieldLabel>
        <FieldDescription>{memoryDescription}</FieldDescription>
        <Textarea
          id="mascot-memory"
          maxLength={1000}
          disabled={saving}
          className="min-h-32 max-h-64 resize-y"
          placeholder="例如，我喜欢徒步，考试结束后想去旅行。"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="flex min-h-8 items-center justify-between text-xs text-muted-foreground">
          <span>{draft.length} / 1000</span>
          {(draft || memory) && (
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => setDraft(draft ? "" : memory)}
            >
              {draft ? "清空" : "撤销"}
            </Button>
          )}
        </div>
        <FieldDescription>
          多云对话还会参考已保存的多云日记。清空此处不会删除日记或聊天记录。
        </FieldDescription>
        {saveError?.field === "memory" && (
          <FieldError>{saveError.message}</FieldError>
        )}
      </Field>
      <footer className="modal-footer">
        <Button
          variant="ghost"
          size="sm"
          className="mr-auto"
          disabled={saving}
          onClick={onOpenDiary}
        >
          <BookOpen aria-hidden="true" />
          管理多云日记
        </Button>
        <Button
          size="sm"
          disabled={saving || draft.trim() === memory}
          onClick={async () => {
            if (await save({ mascotMemory: draft }, "memory")) onSaved();
          }}
        >
          {saving
            ? "正在保存…"
            : draft.trim() || !memory
              ? "保存记忆"
              : "确认遗忘"}
        </Button>
      </footer>
    </div>
  );
}

function CareEditor({
  config,
  paused,
  onSaved,
}: EditorProps & { paused: string }) {
  const { settings, saving, save, saveError } = config;
  const topics = settings?.careTopics?.join("\n") ?? "";
  const [draft, setDraft] = useState(topics);
  const careTopics = draft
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
    <div className="editor-form">
      <FieldGroup className="gap-5">
        <Field>
          <FieldLabel htmlFor="care-interval">关心频率</FieldLabel>
          <SelectField
            id="care-interval"
            items={intervals}
            value={settings?.careIntervalDays ?? 1}
            disabled={saving}
            onValueChange={(careIntervalDays) =>
              void save({ careIntervalDays }, "care")
            }
          />
          <FieldDescription>
            频率自动保存。同一话题至少间隔 7 天。
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="care-topics">允许关注的话题</FieldLabel>
          <Textarea
            id="care-topics"
            aria-invalid={!!topicError}
            className="min-h-24 max-h-52 resize-y"
            placeholder={"旅行计划\n阅读进度"}
            value={draft}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
          />
          {topicError && <FieldError>{topicError}</FieldError>}
          <FieldDescription>
            每行一个，最多 10 个，每个最多 24 个字符。留空由多云根据记录选择。
          </FieldDescription>
        </Field>
        {paused && <FieldDescription role="note">{paused}</FieldDescription>}
        {saveError?.field === "care" && (
          <FieldError>{saveError.message}</FieldError>
        )}
      </FieldGroup>
      <footer className="modal-footer">
        <Button
          size="sm"
          disabled={saving || draft.trim() === topics || !!topicError}
          onClick={async () => {
            if (await save({ careTopics }, "care")) onSaved();
          }}
        >
          保存话题
        </Button>
      </footer>
    </div>
  );
}
