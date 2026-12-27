import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { featureModel } from "../../shared/modelDefaults.mts";
import { getChatModels } from "./aiChatModels";
import { readPreference, savePreference } from "./localPreferences";
import MascotReplyBubble from "./MascotReplyBubble";
import type { MascotAppearance } from "./useMascotAppearance";
import type { MascotSettingsState } from "./useMascotSettings";

export function useMascotSetup(
  username: string | undefined,
  { providers, available, settings }: MascotSettingsState,
) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!username) {
      setOpen(false);
      return;
    }
    if (!providers || !settings) return;
    const key = "four-plans-mascot-voice-intro-" + username;
    if (readPreference(key)) return;
    savePreference(key, "seen");
    const models = getChatModels(
      available,
      featureModel(settings, "chat"),
      null,
    );
    if (!models.options.length) setOpen(true);
  }, [username, providers, available, settings]);
  return { open, show: () => setOpen(true), dismiss: () => setOpen(false) };
}

export default function MascotSetup({
  appearance,
  onSpeaking,
  onDismiss,
  onConfigure,
}: {
  appearance: Pick<MascotAppearance, "name" | "rename">;
  onSpeaking: (active: boolean) => void;
  onDismiss: () => void;
  onConfigure: () => void;
}) {
  const [draft, setDraft] = useState(appearance.name);
  const name = draft.trim();
  const changed = name && name !== appearance.name;

  const text = `你好，我是${appearance.name}！先给我配置一个文本模型，我们就能聊天、一起做计划了。`;
  const [replay, setReplay] = useState(0);
  const [speechError, setSpeechError] = useState("");
  const canSpeak = Boolean(
    window.speechSynthesis && window.SpeechSynthesisUtterance,
  );

  // 初次引导时还没有语音供应商，直接朗读气泡内容。
  useEffect(() => {
    if (!canSpeak || document.hidden) return;
    const speech = window.speechSynthesis;
    const line = new window.SpeechSynthesisUtterance(text);
    line.lang = "zh-CN";
    let active = true;
    function finishSpeech() {
      active = false;
      onSpeaking(false);
    }
    line.onstart = () => onSpeaking(true);
    line.onend = finishSpeech;
    line.onerror = ({ error }) => {
      finishSpeech();
      setSpeechError(
        error === "not-allowed"
          ? "浏览器未允许自动播放，点击喇叭朗读。"
          : "浏览器朗读失败，请检查设备的中文语音。",
      );
    };
    setSpeechError("");
    speech.speak(line);
    return () => {
      if (!active) return;
      line.onstart = line.onend = line.onerror = null;
      speech.cancel();
      finishSpeech();
    };
  }, [canSpeak, text, replay, onSpeaking]);

  function finish() {
    if (changed) appearance.rename(name);
    onDismiss();
  }

  return (
    <MascotReplyBubble
      opening
      pending={false}
      name={appearance.name}
      text={text}
      speechError={speechError}
      onDismiss={onDismiss}
    >
      <form
        className="mt-3 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          finish();
          onConfigure();
        }}
      >
        <Label>
          <span className="shrink-0">我的名字</span>
          <Input
            value={draft}
            placeholder={appearance.name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
          />
        </Label>
        <div className="flex flex-wrap justify-end gap-2">
          {canSpeak && (
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              className="me-auto"
              aria-label="朗读配置提示"
              title="朗读配置提示"
              onClick={() => setReplay((count) => count + 1)}
            >
              <Volume2 />
            </Button>
          )}
          <Button variant="ghost" size="sm" type="button" onClick={finish}>
            {changed ? "只保存名字" : "稍后再说"}
          </Button>
          <Button size="sm" type="submit">
            {changed ? "保存并去配置模型" : "去配置模型"}
          </Button>
        </div>
      </form>
    </MascotReplyBubble>
  );
}
