import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmDialog from "./ConfirmDialog";
import type { SavingsEntry } from "../../shared/contracts";
import { money } from "./savings";

export default function SavingsSelection({
  selected,
  matches,
  filtering,
  onSelect,
  onDeleteMany,
}: {
  selected: SavingsEntry[];
  matches: SavingsEntry[];
  filtering: boolean;
  onSelect: (entries: SavingsEntry[]) => void;
  onDeleteMany: (entries: SavingsEntry[]) => Promise<boolean>;
}) {
  const [pending, setPending] = useState<SavingsEntry[]>();
  const [busy, setBusy] = useState(false);
  let income = 0;
  let expense = 0;
  for (const item of pending ?? selected) {
    if (item.kind === "income") income += item.amountCents;
    else expense += item.amountCents;
  }
  const amounts = [
    income && "收入 " + money(income),
    expense && "支出 " + money(expense),
  ]
    .filter(Boolean)
    .join("，");
  return (
    <div className="ledger-selection">
      <span role="status">已选 {selected.length} 笔</span>
      {selected.length < matches.length && (
        <Button size="sm" variant="ghost" onClick={() => onSelect(matches)}>
          全选{filtering ? "筛选结果" : "整月"} {matches.length} 笔
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => onSelect([])}>
        取消选择
      </Button>
      <Button
        className="ml-auto"
        size="sm"
        variant="destructive"
        onClick={() => setPending(selected)}
      >
        <Trash2 data-icon="inline-start" />
        批量删除
      </Button>
      {pending && (
        <ConfirmDialog
          title={`删除选中的 ${pending.length} 笔收支？`}
          description={`${amounts}。删除后无法恢复。`}
          action="确认删除"
          busy={busy}
          onCancel={() => setPending(undefined)}
          onConfirm={async () => {
            if (busy) return;
            setBusy(true);
            const deleted = await onDeleteMany(pending);
            setBusy(false);
            setPending(undefined);
            if (deleted) onSelect([]);
          }}
        />
      )}
    </div>
  );
}
