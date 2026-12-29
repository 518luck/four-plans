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
import { productDescription, productTitle } from "./skillCatalog";

export const officeSkillIcons = new Map([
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

export function ProductSkillCard({ onOpen }: { onOpen: () => void }) {
  return (
    <ChatCatalogCard
      kind={`内置技能 · ${productSkillName}`}
      icon={<BookOpen size={19} aria-hidden="true" />}
      title={<h3>{productTitle}</h3>}
      trigger={
        <Button
          variant="link"
          type="button"
          className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
          aria-label={`查看${productTitle}使用手册`}
          aria-haspopup="dialog"
          onClick={onOpen}
        />
      }
      toggle={
        <ChevronRight
          className="size-4 text-muted-foreground"
          aria-hidden="true"
        />
      }
    >
      <p>{productDescription}</p>
    </ChatCatalogCard>
  );
}

export function BuiltinOfficeSkillCard({
  name,
  title,
  description,
  shadowed,
}: {
  name: string;
  title: string;
  description: string;
  shadowed?: boolean;
}) {
  const Icon = officeSkillIcons.get(name) ?? FileText;
  return (
    <ChatCatalogCard
      kind={name}
      icon={<Icon aria-hidden="true" size={19} />}
      title={<h3>{title}</h3>}
    >
      <p>{description}</p>
      {shadowed && <p>当前优先使用同名用户技能。</p>}
    </ChatCatalogCard>
  );
}
