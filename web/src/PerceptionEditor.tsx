import { useState } from "react";
import { Search } from "lucide-react";
import type {
  PerceptionScope,
  PerceptionScopes,
} from "../../shared/perception";
import { productPages } from "../../shared/productContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { matchesPerception, type PerceptionOption } from "./perceptionCatalog";
import Modal from "./Modal";

const categories = {
  all: "全部",
  skills: "技能",
  tool: "工具",
  mcp: "MCP",
  extension: "扩展",
  context: "上下文",
};

export default function PerceptionEditor({
  scope,
  scopes,
  options,
  onSave,
  onClose,
}: {
  scope: PerceptionScope;
  scopes: PerceptionScopes;
  options: PerceptionOption[];
  onSave: (scope: PerceptionScope, items: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const global = scope === "global";
  const common = new Set(global ? [] : scopes.global);
  const [draft, setDraft] = useState(() => new Set(scopes[scope] ?? []));
  const localCount = [...draft].filter((id) => !common.has(id)).length;
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const groups = new Map<string, PerceptionOption[]>();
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
    <Modal
      title={global ? "配置全局感知" : `${productPages[scope]} · 页面感知`}
      size="lg"
      fixedHeight
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="flex min-h-0 flex-col">
        <div className="grid gap-3 px-4 py-3 sm:px-6">
          <p className="text-sm text-muted-foreground">
            {global
              ? "勾选所有页面共用的能力。各页面还可以单独添加关联。"
              : "勾选这个页面需要额外关联的能力。共用项请在全局感知中修改。"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              aria-label="能力类别"
              size="sm"
              value={[filter]}
              className="perception-filters max-w-full flex-wrap"
              spacing={1}
              onValueChange={([next]) => {
                if (next) setFilter(next);
              }}
            >
              {Object.entries(categories).map(([key, label]) => (
                <ToggleGroupItem key={key} value={key}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <InputGroup className="w-full sm:w-60">
              <InputGroupInput
                type="search"
                aria-label="搜索可关联的能力"
                placeholder="搜索可关联的能力…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </div>
        </div>
        <div
          key={filter + query}
          className="modal-body min-h-0 flex-1 border-y border-border bg-background px-4 py-3 sm:px-6"
        >
          {!groups.size && (
            <p
              role="status"
              className="py-8 text-center text-sm text-muted-foreground"
            >
              {filter === "mcp" && !query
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
              <ul className="grid gap-2 sm:grid-cols-2">
                {items.map(({ id, title, description, disabled }) => {
                  const shared = common.has(id);
                  return (
                    <li key={id} className="min-w-0">
                      <Label className="context-option">
                        <Checkbox
                          aria-label={title}
                          checked={draft.has(id) || shared}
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
        {error && (
          <div role="alert" className="px-4 pt-2 text-sm text-destructive">
            {error}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 p-4 sm:px-6">
          <div className="flex flex-1 items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
            {global
              ? `共用 ${draft.size} 项`
              : `共用 ${common.size} 项 · 本页 ${localCount} 项`}
            <Button
              size="sm"
              variant="ghost"
              disabled={saving || !draft.size}
              onClick={() => setDraft(new Set())}
            >
              {global ? "清空选择" : "仅用全局"}
            </Button>
          </div>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              取消
            </Button>
            <Button size="sm" disabled={saving} onClick={() => void submit()}>
              {saving ? "正在保存…" : "保存配置"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
