import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import PersonalityFields from "./PersonalityFields";
import { personalityChoices, personalityIcons } from "./personalityChoices";
import {
  applyPersonalityEdits,
  seconds,
  validTuning,
  type PersonalityEdits,
} from "./personalityEdits";
import { useEffect, useRef, useState } from "react";
import { Minus } from "lucide-react";
import type {
  MascotChatSettings,
  SmallTalkScene,
  SpeechBinding,
} from "../../shared/contracts";
import {
  recentSmallTalk,
  isPersonality,
  personalities,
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
  const [edits, setEdits] = useState<PersonalityEdits>({});
  const [saved, setSaved] = useState(false);
  const personality = selection ?? settings.personality;
  const overrides = applyPersonalityEdits(settings.personalityOverrides, edits);
  const draft = personalityTuning(personality, overrides);
  const social = draft.proactive;
  const active = personalityTuning(
    settings.personality,
    settings.personalityOverrides,
  );
  const ActiveIcon = personalityIcons[active.icon];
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
  const invalidPersonality = Object.entries(edits).find(
    ([id, tuning]) => id !== personality && tuning && !validTuning(tuning),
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
            recent: recentSmallTalk(recent.current, draft.recentCount),
            preview: { id: personality, tuning: draft },
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        recent.current = recentSmallTalk(
          [...recent.current, opening.text],
          draft.recentCount,
        );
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
        <ActiveIcon size={17} aria-hidden="true" />
        <span className="max-w-28 truncate" title={active.label}>
          {active.label}
        </span>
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
                  items={personalityChoices(overrides)}
                  onValueChange={(value) => {
                    clearTest();
                    setSaved(false);
                    setSelection(value);
                  }}
                />
              </Label>
              <p className="mascot-tester-hint">
                保存后切换到所选性格，调整按性格保存。
              </p>
            </section>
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
              <PersonalityFields draft={draft} onChange={edit} />
            </section>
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
              请先检查「
              {personalityTuning(invalidPersonality, overrides).label.trim() ||
                personalities[invalidPersonality].label}
              」的性格设置。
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
