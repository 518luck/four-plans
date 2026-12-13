import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useRef, useState } from "react";
import { Minus, Smile } from "lucide-react";
import type {
  MascotChatSettings,
  SmallTalkScene,
  SpeechBinding,
} from "../../shared/contracts";
import {
  canInitiateChat,
  isPersonality,
  personalities,
  personalityLimits,
  personalityTuning,
  type MascotPersonalityId,
  type PersonalityTuning,
} from "../../shared/mascotPersonalities.mts";
import {
  openingText,
  socialOpeningDelay,
} from "../../shared/planConversation.mts";
import { speakMascot } from "./mascotSpeech";
import { generateMascotSmallTalk } from "./api";

const scenes = {
  welcome: "登录问候",
  timed: "定时搭话",
  operation: "操作后搭话",
  finished: "计划做完后",
  focus: "重要计划",
  reminder: "到点提醒",
} as const;
type Scene = keyof typeof scenes;
const sampleTask = { title: "整理今日计划", reminderTime: "16:30" };

function seconds(minutes: number) {
  return Math.round(minutes * 60);
}

const { minPauseSeconds, maxPauseSeconds, lineLength, voiceLength } =
  personalityLimits;

function validInterval(tuning: PersonalityTuning) {
  const [min, max] = tuning.pauseMinutes.map(seconds);
  return min >= minPauseSeconds && max <= maxPauseSeconds && min <= max;
}

function validTuning(tuning: PersonalityTuning) {
  return (
    validInterval(tuning) &&
    [tuning.voice, tuning.welcome, tuning.focus, tuning.reminder].every(
      (value) => value.trim(),
    )
  );
}

export default function MascotPersonalityTester({
  open,
  settings,
  voice,
  onSave,
  onOpenChange,
  saving,
  error,
}: {
  open: boolean;
  settings: MascotChatSettings;
  voice: SpeechBinding | null;
  onSave: (
    settings: Pick<MascotChatSettings, "personality" | "personalityOverrides">,
  ) => Promise<boolean>;
  onOpenChange: (open: boolean) => void;
  saving: boolean;
  error?: string;
}) {
  const [selection, setSelection] = useState<MascotPersonalityId>();
  const [edits, setEdits] = useState<
    Partial<Record<MascotPersonalityId, PersonalityTuning | null>>
  >({});
  const [saved, setSaved] = useState(false);
  const personality = selection ?? settings.personality;
  const overrides = { ...settings.personalityOverrides };
  for (const [id, tuning] of Object.entries(edits)) {
    if (!isPersonality(id)) continue;
    if (tuning) overrides[id] = tuning;
    else delete overrides[id];
  }
  const draft = personalityTuning(personality, overrides);
  const social = canInitiateChat(personality);
  const [selectedScene, setScene] = useState<Scene>("welcome");
  const scene = social ? selectedScene : "reminder";
  const [result, setResult] = useState<{
    text?: string;
    detail?: string;
  } | null>(null);
  const [countdown, setCountdown] = useState<{
    end: number;
    complete: () => void;
  } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const [testError, setTestError] = useState("");
  const [generating, setGenerating] = useState(false);
  const generation = useRef<AbortController | null>(null);
  const recent = useRef<string[]>([]);
  const stop = useRef<(() => void) | null>(null);
  const select = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      stop.current?.();
      generation.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (!open) {
      stop.current?.();
      generation.current?.abort();
      setCountdown(null);
    }
  }, [open]);

  useEffect(() => {
    if (!countdown) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((countdown.end - Date.now()) / 1000));
      setRemaining(left);
      if (!left) {
        setCountdown(null);
        countdown.complete();
      }
    }, 200);
    return () => clearInterval(timer);
  }, [countdown]);

  const min = seconds(draft.pauseMinutes[0]);
  const valid = validTuning(draft);
  const invalidPersonality = Object.entries(overrides).find(
    ([id, tuning]) => id !== personality && !validTuning(tuning),
  )?.[0];

  function clearTest() {
    stop.current?.();
    setSpeechError("");
    generation.current?.abort();
    setTestError("");
    setCountdown(null);
    setResult(null);
  }

  function edit(changes: Partial<PersonalityTuning>) {
    clearTest();
    setSaved(false);
    setEdits({ ...edits, [personality]: { ...draft, ...changes } });
  }

  async function save() {
    if (!valid || saving || invalidPersonality) return;
    if (
      await onSave({
        personality,
        personalityOverrides: overrides,
      })
    ) {
      setEdits({});
      setSelection(undefined);
      setSaved(true);
    }
  }

  function runTest(wait: boolean) {
    if (!valid) return;
    clearTest();
    if (scene === "welcome") {
      setResult({ text: draft.welcome.trim() });
      return;
    }
    if (scene === "focus" || scene === "reminder") {
      setResult({
        text: openingText(scene, sampleTask, personality, draft).trim(),
      });
      return;
    }
    const detail =
      scene === "operation"
        ? `模拟冷却 ${min} 秒后的操作 · 触发概率 ${Math.round(draft.smallTalkChance * 100)}%`
        : undefined;
    if (scene === "operation" && Math.random() >= draft.smallTalkChance) {
      setResult({ detail });
      return;
    }
    const testScene: SmallTalkScene = scene;
    async function generate() {
      const controller = new AbortController();
      generation.current = controller;
      setGenerating(true);
      try {
        const opening = await generateMascotSmallTalk(
          {
            scene: testScene,
            recent: recent.current,
            preview: {
              id: personality,
              voice: draft.voice.trim(),
              guide: draft.smallTalkGuide ?? "",
            },
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        recent.current = [...recent.current, opening.text].slice(-6);
        setResult({ text: opening.text, detail });
      } catch (error) {
        if (!controller.signal.aborted) setTestError((error as Error).message);
      } finally {
        if (generation.current === controller) {
          generation.current = null;
          setGenerating(false);
        }
      }
    }
    if (wait) {
      const delay = socialOpeningDelay(draft, Math.random());
      setRemaining(Math.ceil(delay / 1000));
      setCountdown({
        end: Date.now() + delay,
        complete: () => void generate(),
      });
    } else {
      void generate();
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className="mascot-personality-shortcut"
            aria-label="调整聊天性格"
            title="调整聊天性格"
            disabled={saving}
          />
        }
      >
        <Smile size={17} aria-hidden="true" />
        <span>{personalities[settings.personality].label}</span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={12}
        initialFocus={select}
        className="mascot-tester-window gap-0 p-0"
      >
        <header className="mascot-tester-header">
          <PopoverTitle>性格调试</PopoverTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label="收起性格调试"
            title="收起"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            <Minus size={17} aria-hidden="true" />
          </Button>
        </header>
        <form
          className="mascot-tester"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="mascot-tester-body" inert={saving}>
            <section className="mascot-tester-section">
              <Label>
                聊天性格
                <SelectField
                  ref={select}
                  aria-label="聊天性格"
                  value={personality}
                  disabled={saving}
                  items={Object.entries(personalities).map(
                    ([value, preset]) => ({ value, label: preset.label }),
                  )}
                  onValueChange={(value) => {
                    if (!isPersonality(value)) return;
                    clearTest();
                    setSaved(false);
                    setSelection(value);
                  }}
                />
              </Label>
              <p className="mascot-tester-hint">
                {social
                  ? "保存后切换到所选性格，调整按性格保存。"
                  : "不主动搭话，仍会回复你并提醒到点的计划。"}
              </p>
            </section>
            {social && (
              <section className="mascot-tester-section">
                <h3>主动聊天频率</h3>
                <div className="mascot-tester-grid">
                  {(["最短间隔（秒）", "最长间隔（秒）"] as const).map(
                    (label, index) => (
                      <Label key={label}>
                        {label}
                        <Input
                          type="number"
                          min={minPauseSeconds}
                          max={maxPauseSeconds}
                          step={1}
                          required
                          value={seconds(draft.pauseMinutes[index]) || ""}
                          onChange={({ target }) => {
                            const pauseMinutes: [number, number] = [
                              ...draft.pauseMinutes,
                            ];
                            pauseMinutes[index] =
                              Math.round(target.valueAsNumber) / 60;
                            edit({ pauseMinutes });
                          }}
                        />
                      </Label>
                    ),
                  )}
                </div>
                <Label className="mascot-tester-probability">
                  <span>
                    操作触发概率{" "}
                    <output>{Math.round(draft.smallTalkChance * 100)}%</output>
                  </span>
                  <Slider
                    aria-label="操作触发概率"
                    aria-valuetext={`${Math.round(draft.smallTalkChance * 100)}%`}
                    min={0}
                    max={100}
                    value={Math.round(draft.smallTalkChance * 100)}
                    onValueChange={(value) => {
                      if (typeof value === "number")
                        edit({ smallTalkChance: value / 100 });
                    }}
                  />
                </Label>
                <p className="mascot-tester-hint">
                  定时搭话在区间内随机等待，操作搭话从最短间隔后开始判定。
                </p>
                {!validInterval(draft) && (
                  <p className="mascot-tester-error" role="status">
                    间隔需在 {minPauseSeconds}–{maxPauseSeconds}{" "}
                    秒之间，且最短间隔不能超过最长间隔。
                  </p>
                )}
              </section>
            )}
            <section className="mascot-tester-section">
              <h3>{social ? "场景测试" : "到点提醒测试"}</h3>
              <div className="mascot-tester-actions">
                {social && (
                  <SelectField
                    aria-label="测试场景"
                    value={scene}
                    items={Object.entries(scenes).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                    onValueChange={(value) => {
                      clearTest();
                      setScene(value as Scene);
                    }}
                  />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={!valid || generating}
                  onClick={() => runTest(false)}
                >
                  立即测试
                </Button>
                {scene === "timed" && (
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    disabled={!valid || generating}
                    onClick={countdown ? clearTest : () => runTest(true)}
                  >
                    {countdown ? "停止计时" : "开始计时"}
                  </Button>
                )}
              </div>
              {generating && (
                <p className="mascot-tester-hint" role="status">
                  正在生成搭话…
                </p>
              )}
              {testError && (
                <p className="mascot-tester-error" role="alert">
                  {testError}
                </p>
              )}
              {countdown && (
                <p className="mascot-tester-hint">预计 {remaining} 秒后搭话</p>
              )}
              {result && (
                <div className="mascot-tester-result">
                  <div role="status">
                    <p>{result.text ?? "这次没有触发搭话。"}</p>
                    {result.detail && <small>{result.detail}</small>}
                  </div>
                  {voice && result.text && (
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={() => {
                        if (!result.text) return;
                        if (playing) {
                          stop.current?.();
                          return;
                        }
                        setSpeechError("");
                        setPlaying(true);
                        stop.current = speakMascot(result.text, {
                          preview: voice,
                          onEnd: () => setPlaying(false),
                          onError: setSpeechError,
                        });
                      }}
                    >
                      {playing ? "停止试听" : "试听"}
                    </Button>
                  )}
                </div>
              )}
              {speechError && (
                <p className="mascot-tester-error" role="alert">
                  {speechError}
                </p>
              )}
            </section>
            <section className="mascot-tester-section">
              <h3>话术与回复口吻</h3>
              <Label>
                AI 回复口吻
                <Textarea
                  rows={2}
                  required
                  maxLength={voiceLength}
                  value={draft.voice}
                  onChange={({ target }) => edit({ voice: target.value })}
                />
              </Label>
              {(["welcome", "focus", "reminder"] as const)
                .filter((key) => social || key === "reminder")
                .map((key) => (
                  <Label key={key}>
                    {scenes[key]}
                    <Input
                      required
                      maxLength={lineLength}
                      value={draft[key]}
                      onChange={({ target }) => edit({ [key]: target.value })}
                    />
                  </Label>
                ))}
              <p className="mascot-tester-hint">
                <code>{"{title}"}</code> 会替换为计划名称，
                <code>{"{time}"}</code> 会替换为提醒时间。
              </p>
            </section>
            {social && (
              <section className="mascot-tester-section">
                <h3>日常搭话</h3>
                <Label>
                  搭话偏好
                  <Textarea
                    rows={2}
                    maxLength={voiceLength}
                    placeholder="例如：聊聊当下的小事，语气轻松，少用反问。"
                    value={draft.smallTalkGuide ?? ""}
                    onChange={({ target }) =>
                      edit({
                        smallTalkGuide: target.value.trim()
                          ? target.value
                          : undefined,
                      })
                    }
                  />
                </Label>
                <p className="mascot-tester-hint">
                  模型会结合性格、时间和当下场景生成搭话。留空时按性格自由发挥。
                </p>
              </section>
            )}
          </div>
          {error && (
            <p
              role="alert"
              className="mascot-tester-error mascot-tester-save-error"
            >
              {error}
            </p>
          )}
          {isPersonality(invalidPersonality) && (
            <p
              role="status"
              className="mascot-tester-error mascot-tester-save-error"
            >
              请先检查「{personalities[invalidPersonality].label}
              」的间隔和必填话术。
            </p>
          )}
          <footer className="mascot-tester-footer">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={saving}
              onClick={() => {
                clearTest();
                setSaved(false);
                setEdits({ ...edits, [personality]: null });
              }}
            >
              恢复默认
            </Button>
            <span role="status" className="mascot-tester-save-status">
              {saved && !saving ? "已保存" : ""}
            </span>
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={saving}
              onClick={() => {
                clearTest();
                setEdits({});
                setSelection(undefined);
                setSaved(false);
                onOpenChange(false);
              }}
            >
              取消
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={!valid || Boolean(invalidPersonality) || saving}
            >
              {saving ? "正在保存…" : "保存调整"}
            </Button>
          </footer>
        </form>
      </PopoverContent>
    </Popover>
  );
}
