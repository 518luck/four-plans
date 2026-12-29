import { useState } from "react";
import {
  BookOpen,
  ChevronRight,
  File as FileIcon,
  FileText,
  Presentation,
  Sheet,
  Sparkles,
} from "lucide-react";
import type { AiChatSkillSummary } from "../../shared/contracts";
import { productSkillName } from "../../shared/systemSkills";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ChatCatalogCard } from "./ChatCatalogCard";
import type { BuiltinSkill } from "./skillCatalog";
import SkillEditor from "./SkillEditor";

const builtinIcons = new Map([
  [productSkillName, BookOpen],
  ["office-docx", FileText],
  ["office-pptx", Presentation],
  ["office-xlsx", Sheet],
  ["office-pdf", FileIcon],
]);

export function UserSkillCard({
  skill,
  saving,
  onEdit,
  onToggle,
}: {
  skill: AiChatSkillSummary;
  saving: boolean;
  onEdit: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const { name, description, enabled } = skill;
  return (
    <ChatCatalogCard
      kind="Skill"
      icon={<Sparkles size={19} aria-hidden="true" />}
      title={<h3>{name}</h3>}
      trigger={
        <Button
          variant="link"
          type="button"
          className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
          aria-label={`编辑技能 ${name}`}
          aria-haspopup="dialog"
          disabled={saving}
          onClick={onEdit}
        />
      }
      toggle={
        <Switch
          checked={enabled}
          disabled={saving}
          aria-label={`启用技能：${name}`}
          onCheckedChange={onToggle}
        />
      }
    >
      <p title={description}>{description}</p>
    </ChatCatalogCard>
  );
}

export function BuiltinSkillCard({
  skill,
  userSkills,
  onUnauthorized,
}: {
  skill: BuiltinSkill;
  userSkills: AiChatSkillSummary[] | null;
  onUnauthorized: () => void;
}) {
  const { name, title, description } = skill;
  const [open, setOpen] = useState(false);
  const Icon = builtinIcons.get(name) ?? FileText;
  const shadowed =
    name !== productSkillName &&
    userSkills?.some((item) => item.enabled && item.name === name);
  return (
    <>
      <ChatCatalogCard
        kind={`内置技能 · ${name}`}
        icon={<Icon aria-hidden="true" size={19} />}
        title={<h3>{title}</h3>}
        trigger={
          <Button
            variant="link"
            type="button"
            className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
            aria-label={`查看内置技能 ${title}`}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          />
        }
        toggle={
          <ChevronRight
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        }
      >
        <p>{description}</p>
        {shadowed && <p>当前优先使用同名用户技能。</p>}
      </ChatCatalogCard>
      {open && (
        <SkillEditor
          name={name}
          builtinTitle={title}
          onClose={() => setOpen(false)}
          onUnauthorized={onUnauthorized}
        />
      )}
    </>
  );
}
