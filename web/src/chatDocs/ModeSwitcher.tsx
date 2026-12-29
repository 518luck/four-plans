// Adapted from Open Artifacts apps/dashboard/src/viewer/doc/DocModeSwitcher.tsx
// a89357a11cabaf4974f0bd67b1f3d45514dc0b8b, MIT © 2026 Open Artifacts contributors.
// Single-owner docs have all three modes. Use the host's Base UI menu.
import { Check, ChevronDown, Eye, Pencil, PencilLine } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

const modes = {
  editing: { label: "编辑", hint: "直接修改文本", icon: Pencil },
  suggesting: { label: "建议", hint: "文字修订将作为建议", icon: PencilLine },
  viewing: { label: "查看", hint: "隐藏建议和评论", icon: Eye },
};
export type Mode = keyof typeof modes;

export default function ModeSwitcher({
  mode,
  onChange,
}: {
  mode: Mode;
  onChange: (mode: Mode) => void;
}) {
  const { label, icon: Icon } = modes[mode];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="doc-action"
        aria-label={"文档模式，" + label}
      >
        <Icon />
        {label}
        <ChevronDown className="doc-chevron" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" aria-label="文档模式">
        {(Object.keys(modes) as Mode[]).map((key) => {
          const { label, hint, icon: Symbol } = modes[key];
          return (
            <DropdownMenuItem key={key} onClick={() => onChange(key)}>
              <Symbol />
              <span>
                {label}
                <span className="block text-xs text-muted-foreground">
                  {hint}
                </span>
              </span>
              {key === mode && <Check className="ml-auto" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
