import { useEffect, useState } from "react";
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
    const key = "four-plans-mascot-intro-" + username;
    if (readPreference(key)) return;
    savePreference(key, "seen");
    const models = getChatModels(available, featureModel(settings, "chat"), null);
    if (!models.options.length) setOpen(true);
  }, [username, providers, available, settings]);
  return { open, dismiss: () => setOpen(false) };
}

export default function MascotSetup({
  appearance,
  onDismiss,
  onConfigure,
}: {
  appearance: Pick<MascotAppearance, "name" | "rename">;
  onDismiss: () => void;
  onConfigure: () => void;
}) {
  const [draft, setDraft] = useState(appearance.name);
  const name = draft.trim();
  const changed = name && name !== appearance.name;

  function finish() {
    if (changed) appearance.rename(name);
    onDismiss();
  }

  return (
    <MascotReplyBubble
      opening
      pending={false}
      name={appearance.name}
      text={`你好，我是${appearance.name}！给我配个模型，我们就能聊天、一起做计划了。`}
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
