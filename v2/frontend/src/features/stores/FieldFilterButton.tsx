import { useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { Segmented } from "@/components/Segmented";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateRangeButton } from "@/features/stores/DateRangeFilter";
import { COMPARE_LABELS, fieldChipLabel, PRESENCE_FIELD_TYPES, presenceOptions } from "@/features/stores/filters";
import type { FieldDef, FilterOption } from "@/lib/api/types";
import { cn, FILTER_TRIGGER } from "@/lib/utils";
import { COMPARE_OPS, FIELD_NUMBER, fieldFilterActive, NO_RANGE, rangeActive, toggleValue, useStoresUi } from "@/stores/ui";

const ACTIVE = "border-brand/40 bg-brand/10 text-brand hover:bg-brand/15 hover:text-brand";

/** A project field marked Filter in Settings, in the filter bar under its label: a day range, a number comparison,
 *  its options with store counts ("" = no value), or for a text, phone or email field Yes / No (has a value). */
export function FieldFilterButton({ field, options }: { field: FieldDef; options: FilterOption[] | undefined }) {
  const filter = useStoresUi((state) => state.fields[field.key]);
  const setFieldFilter = useStoresUi((state) => state.setFieldFilter);
  const label = field.label;
  if (field.type === "date") {
    const range = filter?.kind === "date" ? filter.range : NO_RANGE;
    return <DateRangeButton label={label} range={range} onChange={(next) => setFieldFilter(field.key, rangeActive(next) ? { kind: "date", range: next } : null)} />;
  }
  const active = fieldFilterActive(filter);
  const text = active && filter ? fieldChipLabel(label, filter) : label;
  const trigger = (
    <Button variant="outline" size="sm" aria-label={text} className={cn(FILTER_TRIGGER, "max-w-52", active && ACTIVE)}>
      <span className="truncate">{text}</span>
      <ChevronDown />
    </Button>
  );
  if (field.type === "number") {
    return <NumberFieldButton fieldKey={field.key} label={label} trigger={trigger} />;
  }
  if (PRESENCE_FIELD_TYPES.has(field.type)) {
    // Yes or No, one at a time: picking the chosen one again turns the filter off.
    const chosen = filter?.kind === "presence" ? filter.value : null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56 p-1">
          {presenceOptions(options).map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={chosen === option.value}
              onCheckedChange={() => setFieldFilter(field.key, chosen === option.value ? null : { kind: "presence", value: option.value })}
              onSelect={(event) => event.preventDefault()}
            >
              <span className="flex-1">{option.text}</span>
              {option.count !== undefined && <span className="font-mono text-xs text-slate-400">{option.count}</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  const selected = filter?.kind === "select" ? filter.values : [];
  const listed = options ?? [];
  const all = [...listed, ...selected.filter((value) => !listed.some((option) => option.value === value)).map((value) => ({ value, count: 0 }))];
  const toggle = (value: string) => {
    const values = toggleValue(selected, value);
    setFieldFilter(field.key, values.length ? { kind: "select", values } : null);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto p-1">
        {all.length === 0 ? (
          <p className="px-2 py-3 text-center text-xs text-slate-400">No values</p>
        ) : (
          all.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value || "(blank)"}
              checked={selected.includes(option.value)}
              onCheckedChange={() => toggle(option.value)}
              onSelect={(event) => event.preventDefault()}
            >
              <span className="flex-1">{option.value || "(no value)"}</span>
              <span className="font-mono text-xs text-slate-400">{option.count}</span>
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NumberFieldButton({ fieldKey, label, trigger }: { fieldKey: string; label: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const filter = useStoresUi((state) => state.fields[fieldKey]);
  const setFieldFilter = useStoresUi((state) => state.setFieldFilter);
  const comparison = filter?.kind === "number" ? filter : { kind: "number" as const, op: "gt" as const, value: "" };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto items-center gap-2 p-2">
        <Segmented
          label={`${label}: comparison`}
          options={COMPARE_OPS.map((op) => ({ value: op, text: COMPARE_LABELS[op].symbol, name: COMPARE_LABELS[op].name }))}
          value={comparison.op}
          onChange={(op) => setFieldFilter(fieldKey, { ...comparison, op })}
          className="[&_button]:w-10 [&_button]:text-sm"
        />
        <Input
          autoFocus
          inputMode="decimal"
          aria-label={`${label}: number`}
          placeholder="Any"
          value={comparison.value}
          onChange={(event) => setFieldFilter(fieldKey, { ...comparison, value: event.target.value.replace(/[^\d.-]/g, "").slice(0, 20) })}
          onKeyDown={(event) => event.key === "Enter" && setOpen(false)}
          className="h-9 w-24 bg-white text-center tabular-nums"
        />
        {FIELD_NUMBER.test(comparison.value) && (
          <Button variant="ghost" size="icon" aria-label={`Clear ${label}`} onClick={() => setFieldFilter(fieldKey, null)}>
            <X />
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
