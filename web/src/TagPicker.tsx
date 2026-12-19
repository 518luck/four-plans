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
import type { Tag, TagScope } from "../../shared/contracts";
import { BlogTagBadges, TagDot } from "./TagBadge";
import { tagScopeLabels } from "./tags";
import TagDialog, { type TagDraft, type TagDialogDraft } from "./TagDialog";

export default function TagPicker({
  scope,
  tags,
  value,
  disabled,
  onChange,
  onSaveTag,
}: {
  scope: TagScope;
  tags: Tag[];
  value: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
  onSaveTag: (draft: TagDraft) => Promise<Tag>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<TagDialogDraft | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const term = query.trim();
  const matches = open
    ? tags.filter((tag) => tag.name.toLowerCase().includes(term.toLowerCase()))
    : [];
  const selectedTags = tags.filter((tag) => value.includes(tag.id));
  const blog = scope === "blog";
  const label = tagScopeLabels[scope] + "标签";
  const createFromSearch = Boolean(term && !matches.length);
  const triggerLabel = blog ? "选择文章标签" : "选择标签";
  const names = selectedTags.map((tag) => tag.name).join("、");

  async function saveTag(input: TagDraft) {
    const saved = await onSaveTag(input);
    if (!input.id) {
      onChange([...value, saved.id]);
      setQuery("");
    }
    setDraft(null);
  }

  return (
    <div className={blog ? "blog-tag-tools" : "task-tag-tools"}>
      {!blog && selectedTags.length > 0 && (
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
                  <TagDot color={tag.color} />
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
              className={blog ? "blog-tag-trigger" : "task-tag-trigger"}
              variant="ghost"
              size={blog && selectedTags.length ? "sm" : "icon-sm"}
              type="button"
              aria-label={
                names ? `${triggerLabel}，已选${names}` : triggerLabel
              }
              title={names || triggerLabel}
              disabled={disabled}
            />
          }
        >
          {blog && <BlogTagBadges tags={selectedTags} />}
          <TagPlus aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="task-tag-popover"
          aria-label={`选择${label}`}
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
                  <Command.List label={label}>
                    <Command.Group className="task-tag-group">
                      {!tags.length && !term && (
                        <p className="task-tag-empty">暂无标签</p>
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
                              <TagDot color={tag.color} />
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
                    {matches.length > 0 && <Separator />}
                    <Command.Group className="task-tag-group">
                      <Command.Item
                        className="task-tag-item task-tag-create"
                        value="create-tag"
                        disabled={disabled}
                        onSelect={() =>
                          setDraft({
                            scope,
                            name: createFromSearch ? term : "",
                          })
                        }
                      >
                        {createFromSearch ? (
                          <Plus aria-hidden="true" />
                        ) : (
                          <TagPlus aria-hidden="true" />
                        )}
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
            <TagDialog
              draft={draft}
              saving={disabled}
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
