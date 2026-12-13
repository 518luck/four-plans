import { Layers } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { scenes, templateOptions, type Template } from "./templates";

function Preview({ value }: { value: Exclude<Template, "auto"> }) {
  const scene = scenes[value];
  return (
    <svg
      aria-hidden="true"
      className="size-auto rounded-sm bg-muted"
      width="62"
      height="30"
      viewBox="0 0 100 48"
    >
      {scene.peaks.map(([x, w, h], i) => {
        const y = h > 0 ? 32 : 48;
        return (
          <path
            transform={`translate(${100 * x} ${y}) scale(${w * 100} ${70 * Math.abs(h)})`}
            key={i}
            fill={h > 0 ? "#6c9497" : "#678571"}
            opacity={0.45 + i * 0.1}
            d="M-1 0 L-.65 -.25 -.44 -.31 -.15 -.9 0 -1 .17 -.72 .26 -.76 .58 -.24 1 0 Z"
          />
        );
      })}
      <polyline
        points={[[0, 0], ...scene.bends, [1, 0]]
          .map(([x, y]) => `${100 * x},${30 + 90 * y}`)
          .join(" ")}
        stroke="#bf874d"
        strokeWidth="3"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export default function TemplatePicker({
  value,
  onChange,
}: {
  value: Template;
  onChange: (next: Template) => void;
}) {
  return (
    <Select
      items={templateOptions}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label="山路模板库" className="w-full">
        <Layers aria-hidden="true" />
        模板库
        <span className="truncate">
          {value === "auto" ? "自动" : scenes[value].label}
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {templateOptions.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              <span className="flex items-center gap-3">
                {item.value === "auto" ? (
                  <span className="flex w-[62px] justify-center">
                    <Layers aria-hidden="true" />
                  </span>
                ) : (
                  <Preview value={item.value} />
                )}
                {item.label}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
