import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarSync,
  Layers,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type SavingsEntry,
} from "../../shared/contracts";
import SelectField from "./SelectField";
import type { EntryFilter } from "./savings";

const kinds = [
  { value: "all", label: "全部收支", Icon: SlidersHorizontal },
  { value: "income", label: "收入", Icon: ArrowDownLeft },
  { value: "expense", label: "全部支出", Icon: ArrowUpRight },
  { value: "fixed", label: "固定开支", Icon: CalendarSync },
  { value: "variable", label: "普通支出", Icon: ArrowUpRight },
] as const;

export default function SavingsFilters({
  entries,
  filter,
  onChange,
}: {
  entries: SavingsEntry[];
  filter: EntryFilter;
  onChange: (filter: EntryFilter) => void;
}) {
  const used = new Set(entries.map((entry) => entry.category));
  const categories = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]
    .filter((category) => used.has(category) || category === filter.category)
    .map((value) => ({ value, label: value }));
  return (
    <div className="ledger-toolbar" role="search" aria-label="筛选收支">
      <InputGroup>
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="搜索收支明细"
          placeholder="搜索分类、备注、金额或日期"
          value={filter.query}
          onChange={(e) => onChange({ ...filter, query: e.target.value })}
        />
        {filter.query && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              aria-label="清空搜索"
              onClick={() => onChange({ ...filter, query: "" })}
            >
              <X />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      <SelectField<EntryFilter["kind"]>
        aria-label="收支类型"
        items={kinds}
        value={filter.kind}
        onValueChange={(kind) => onChange({ ...filter, kind })}
      />
      <SelectField<EntryFilter["category"]>
        aria-label="收支分类"
        items={[
          { value: "all", label: "全部分类", Icon: Layers },
          ...categories,
        ]}
        value={filter.category}
        onValueChange={(category) => onChange({ ...filter, category })}
      />
    </div>
  );
}
