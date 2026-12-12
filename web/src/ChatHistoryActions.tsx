import { Ellipsis, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function ChatHistoryActions({
  title,
  pinned,
  disabled,
  onPin,
  onRename,
  onDelete,
}: {
  title: string;
  pinned: boolean;
  disabled: boolean;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const pinLabel = pinned ? "取消置顶" : "置顶";
  return (
    <div className="ai-chat-history-actions">
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        aria-label={`${pinLabel}：${title}`}
        aria-pressed={pinned}
        title={pinLabel}
        disabled={disabled}
        onClick={onPin}
      >
        <Pin className="rotate-45" aria-hidden="true" />
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={`更多：${title}`}
              title="更多"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-40">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onPin}>
              {pinned ? (
                <PinOff aria-hidden="true" />
              ) : (
                <Pin className="rotate-45" aria-hidden="true" />
              )}
              {pinLabel}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onRename}>
              <Pencil aria-hidden="true" />
              重命名
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 aria-hidden="true" />
              删除
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
