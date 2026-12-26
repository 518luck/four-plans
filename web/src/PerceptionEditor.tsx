import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import type {
  PerceptionScope,
  PerceptionScopes,
} from "../../shared/perception";
import { productPages } from "../../shared/productContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { matchesPerception, type PerceptionOption } from "./perceptionCatalog";
import SelectField from "./SelectField";

const categories = [
  { value: "all", label: "全部类别" },
  { value: "skills", label: "技能" },
  { value: "tool", label: "工具" },
  { value: "mcp", label: "MCP" },
  { value: "extension", label: "扩展" },
  { value: "context", label: "上下文" },
];

export default function PerceptionEditor({
  scope,
  scopes,
  options,
  query,
  onSave,
  onClose,
}: {
  scope: PerceptionScope;
  scopes: PerceptionScopes;
  options: PerceptionOption[];
  query: string;
  onSave: (scope: PerceptionScope, items: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const global = scope === "global";
  const common = new Set(global ? [] : scopes.global);
  const [draft, setDraft] = useState(() => new Set(scopes[scope] ?? []));
  const localCount = [...draft].filter((id) => !common.has(id)).length;
  const [filter, setFilter] = useState("all");
  const [status, setStatus] = useState("all");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    title.current?.closest('[role="tabpanel"]')?.scrollTo(0, 0);
    title.current?.closest(".ai-chat-more-page")?.scrollTo(0, 0);
  }, [query]);
  const groups = new Map<string, PerceptionOption[]>();
  const checked = (id: string) => draft.has(id) || common.has(id);
  let selected = 0;
  let total = 0;
  const choices = [...options];
  for (const id of new Set([...common, ...draft])) {
    if (!options.some((option) => option.id === id))
      choices.push({ id, title: id.split(":")[1], group: "原定义已移除" });
  }
  for (const item of choices) {
    const type = item.id.split(":")[0];
    const category = type === "skill" || type === "builtin" ? "skills" : type;
    if (filter !== "all" && filter !== category) continue;
    if (!matchesPerception(query, item)) continue;
    total++;
    if (checked(item.id)) selected++;
    if (status === "selected" && !checked(item.id)) continue;
    if (status === "unselected" && checked(item.id)) continue;
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group)!.push(item);
  }
  function toggle(id: string, checked: boolean) {
    const next = new Set(draft);
    if (checked) next.add(id);
    else next.delete(id);
    setDraft(next);
  }
  async function submit() {
    setSaving(true);
    setError("");
    try {
      await onSave(scope, [...draft]);
    } catch (cause) {
      setError((cause as Error).message);
      setSaving(false);
    }
  }
  return (
    <section
      aria-labelledby="perception-detail-title"
      className="perception-editor"
    >
      <header className="perception-editor-heading">
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="返回感知范围"
          title="返回感知范围"
          disabled={saving}
          onClick={onClose}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h1
          id="perception-detail-title"
          className="text-xl font-semibold outline-none wrap-anywhere"
          tabIndex={-1}
          ref={title}
        >
          {global ? "全局感知" : productPages[scope]}
        </h1>
        <div className="perception-editor-actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={saving || !draft.size}
            onClick={() => setDraft(new Set())}
          >
            {global ? "清空选择" : "仅用全局"}
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void submit()}>
            <Check data-icon="inline-start" aria-hidden="true" />
            {saving ? "正在保存…" : "保存配置"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="col-span-full text-sm text-destructive">
            {error}
          </p>
        )}
      </header>
      <p className="text-[13px] text-muted-foreground">
        {global
          ? `已选 ${draft.size} 项，保存后所有页面共用。这里的勾选只影响展示。`
          : `全局共用 ${common.size} 项，本页另选 ${localCount} 项。共用项请在全局感知中修改。`}
      </p>
      <div className="perception-toolbar">
        <ToggleGroup
          aria-label="勾选状态"
          size="sm"
          value={[status]}
          className="perception-filters"
          spacing={1}
          onValueChange={([next]) => {
            if (next) setStatus(next);
          }}
        >
          <ToggleGroupItem value="all">
            全部 <span>{total}</span>
          </ToggleGroupItem>
          <ToggleGroupItem value="selected">
            已选 <span>{selected}</span>
          </ToggleGroupItem>
          <ToggleGroupItem value="unselected">
            未选 <span>{total - selected}</span>
          </ToggleGroupItem>
        </ToggleGroup>
        <SelectField
          aria-label="能力类别"
          size="sm"
          items={categories}
          value={filter}
          onValueChange={setFilter}
          className="w-fit"
        />
      </div>
      <div>
        {!groups.size && (
          <p
            role="status"
            className="py-8 text-center text-sm text-muted-foreground"
          >
            {filter === "mcp" && !query && !total
              ? "还没有 MCP 服务，请先在「插件 → MCP」中添加。"
              : "没有匹配的能力"}
          </p>
        )}
        {Array.from(groups, ([name, items]) => (
          <section
            className="mb-5 grid gap-2 last:mb-0"
            aria-label={name}
            key={name}
          >
            <h3 className="text-sm font-semibold">{name}</h3>
            <ul className="perception-choices">
              {items.map(({ id, title, description, disabled }) => {
                const shared = common.has(id);
                return (
                  <li key={id} className="min-w-0">
                    <Label className="context-option">
                      <Checkbox
                        aria-label={title}
                        checked={checked(id)}
                        disabled={saving || shared}
                        onCheckedChange={(checked) => toggle(id, checked)}
                      />
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-1.5 wrap-anywhere">
                          {title}
                          {shared && (
                            <span className="perception-note">全局共用</span>
                          )}
                          {disabled && (
                            <span className="perception-note">已停用</span>
                          )}
                        </span>
                        {description && (
                          <span
                            className="line-clamp-2 text-xs font-normal text-muted-foreground"
                            title={description}
                          >
                            {description}
                          </span>
                        )}
                      </span>
                    </Label>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
