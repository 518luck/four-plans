import { ScrollArea } from "@base-ui/react/scroll-area";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Command } from "cmdk";
import { Check, Palette, Plus, Search, TagPlus } from "lucide-react";
import { useRef, useState } from "react";
import type { TaskTag } from "../../shared/contracts";
import { TaskTagDot } from "./TaskTagBadge";
import TaskTagDialog, {
  type TaskTagDraft,
  type TaskTagDialogDraft,
} from "./TaskTagDialog";

export default function TaskTagPicker({
  tags,
  value,
  disabled,
  saving,
  onChange,
  onSaveTag,
}: {
  tags: TaskTag[];
  value: string[];
  disabled: boolean;
  saving: boolean;
  onChange: (ids: string[]) => void;
  onSaveTag: (draft: TaskTagDraft) => Promise<TaskTag>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<TaskTagDialogDraft | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const term = query.trim();
  const matches = tags.filter((tag) =>
    tag.name.toLowerCase().includes(term.toLowerCase()),
  );
  const selectedTags = tags.filter((tag) => value.includes(tag.id));
  const createFromSearch = Boolean(term && !matches.length);
  const triggerLabel = selectedTags.length
    ? `选择标签（已选 ${selectedTags.length} 个）`
    : "选择标签";

  async function saveTag(input: TaskTagDraft) {
    const saved = await onSaveTag(input);
    if (!input.id) {
      onChange([...value, saved.id]);
      setQuery("");
    }
    setDraft(null);
  }

  return (
    <div className="task-tag-tools">
      {selectedTags.length > 0 && (
        <ScrollArea.Root className="task-tag-chips">
          <ScrollArea.Viewport className="task-tag-chips-viewport">
            <ScrollArea.Content className="task-tag-chips-content">
              {selectedTags.map((tag) => (
                <span
                  className="task-tag-chip"
                  key={tag.id}
                  title={tag.name}
                  style={{
                    backgroundColor: `color-mix(in srgb, ${tag.color} 15%, transparent)`,
                  }}
                >
                  <TaskTagDot color={tag.color} />
                  <span className="sr-only">{tag.name}</span>
                </span>
              ))}
            </ScrollArea.Content>
          </ScrollArea.Viewport>
        </ScrollArea.Root>
      )}
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          if (draft) {
            details.cancel();
            return;
          }
          if (next) setQuery("");
          setOpen(next);
        }}
      >
        <PopoverTrigger
          render={
            <Button
              className="task-tag-trigger"
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={triggerLabel}
              title="选择标签"
              disabled={disabled}
            />
          }
        >
          <TagPlus aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="task-tag-popover"
          aria-label="选择计划标签"
          initialFocus={searchRef}
        >
          <Command label="搜索标签" shouldFilter={false} loop>
            <InputGroup className="task-tag-search">
              <Command.Input
                ref={searchRef}
                placeholder="搜索标签…"
                value={query}
                onValueChange={(search) => {
                  setQuery(search);
                  if (viewportRef.current) viewportRef.current.scrollTop = 0;
                }}
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
            <ScrollArea.Root>
              <ScrollArea.Viewport ref={viewportRef} className="task-tag-list">
                <ScrollArea.Content style={{ minWidth: 0 }}>
                  <Command.List label="计划标签">
                    <Command.Group className="task-tag-group">
                      {!tags.length && !term && (
                        <p className="task-tag-empty">还没有标签，新建一个吧</p>
                      )}
                      {matches.map((tag) => {
                        const selected = value.includes(tag.id);
                        return (
                          <div className="task-tag-option" key={tag.id}>
                            <Command.Item
                              className="task-tag-item min-w-0 flex-1"
                              value={tag.id}
                              title={tag.name}
                              disabled={disabled}
                              aria-label={
                                selected ? `${tag.name}，已选` : tag.name
                              }
                              onSelect={() =>
                                onChange(
                                  selected
                                    ? value.filter((id) => id !== tag.id)
                                    : [...value, tag.id],
                                )
                              }
                            >
                              <TaskTagDot color={tag.color} />
                              <span className="min-w-0 flex-1 truncate">
                                {tag.name}
                              </span>
                              <Check
                                className={selected ? undefined : "invisible"}
                                aria-hidden="true"
                              />
                            </Command.Item>
                            <Command.Item
                              className="task-tag-item task-tag-recolor"
                              value={`color-${tag.id}`}
                              aria-label={`修改「${tag.name}」的颜色`}
                              title="修改颜色"
                              disabled={disabled}
                              onSelect={() => setDraft(tag)}
                            >
                              <Palette aria-hidden="true" />
                            </Command.Item>
                          </div>
                        );
                      })}
                    </Command.Group>
                    {(matches.length > 0 || !term) && <Separator />}
                    <Command.Group className="task-tag-group">
                      <Command.Item
                        className="task-tag-item task-tag-create"
                        value="create-tag"
                        disabled={disabled}
                        onSelect={() =>
                          setDraft({ name: createFromSearch ? term : "" })
                        }
                      >
                        <span
                          className="task-tag-create-icon"
                          aria-hidden="true"
                        >
                          {createFromSearch ? <Plus /> : <TagPlus />}
                        </span>
                        <span className="min-w-0 truncate">
                          {createFromSearch ? `创建 ${term}` : "新建标签"}
                        </span>
                      </Command.Item>
                    </Command.Group>
                  </Command.List>
                </ScrollArea.Content>
              </ScrollArea.Viewport>
            </ScrollArea.Root>
          </Command>
          {draft && (
            <TaskTagDialog
              draft={draft}
              saving={saving}
              finalFocus={searchRef}
              onClose={() => setDraft(null)}
              onSave={saveTag}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
