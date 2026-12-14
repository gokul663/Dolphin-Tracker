import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionTitle } from "@/features/settings/DetailsSection";
import { useUpdateProject } from "@/features/projects/api";
import { storesApi } from "@/lib/api/resources";
import type { FieldDefInput, FieldType, Project, StoreFieldSpec } from "@/lib/api/types";
import { FIELD_TYPES, keyFromLabel, moveItem, schemaErrors } from "@/lib/validation/fields";
import { ALWAYS_FILTERS, builtinFilterable, FILTERABLE_FIELD_TYPES, PRESENCE_FIELD_TYPES, SEARCHED } from "@/features/stores/filters";
import { useStoreFields } from "@/features/places/api";
import { Segmented } from "@/components/Segmented";

/** How the table lists the fields. Only Saved order can be rearranged: it is the order the filters, the stores table
 *  and exports use. The sorted views change nothing that is saved. */
type Order = "label" | "key" | "saved";
const ORDERS: { value: Order; text: string }[] = [
  { value: "label", text: "Label A–Z" },
  { value: "key", text: "Key A–Z" },
  { value: "saved", text: "Saved order" },
];
const ORDER_KEY = "dt.settings.fieldOrder";
function storedOrder(): Order {
  try {
    const value = window.localStorage.getItem(ORDER_KEY);
    return value === "key" || value === "saved" ? value : "label";
  } catch {
    return "label";
  }
}
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/** A table row: one of the project's extra fields (by its index in `rows`), or a built-in store detail. */
type Entry = { index: number } | { spec: StoreFieldSpec };

/** The rows in display order. Saved order: the extra fields as saved, then the built-in details in the drawer's
 *  order. Sorted: both kinds together; extra fields not saved yet stay at the bottom, in the order they were added, so
 *  a row does not jump while its label is typed. */
function displayOrder(rows: readonly Row[], builtins: readonly StoreFieldSpec[], order: Order): Entry[] {
  const extras: Entry[] = rows.map((_, index) => ({ index }));
  const details: Entry[] = builtins.map((spec) => ({ spec }));
  if (order === "saved") return [...extras, ...details];
  const text = (entry: Entry) => {
    if ("spec" in entry) return order === "label" ? entry.spec.label : entry.spec.name;
    const row = rows[entry.index]!;
    return order === "label" ? row.label : row.key;
  };
  const sortable = [...extras.filter((entry) => "index" in entry && rows[entry.index]!.saved), ...details];
  sortable.sort((a, b) => byText(text(a), text(b)));
  return [...sortable, ...extras.filter((entry) => "index" in entry && !rows[entry.index]!.saved)];
}

/** What a built-in detail is, as the Type column says it, and how it filters. */
function builtinType(spec: StoreFieldSpec): { type: string; filter: string } {
  if (spec.name === "source_date") return { type: "Date", filter: "a date range" };
  switch (spec.kind) {
    case "int": return { type: "Number", filter: "a number comparison" };
    case "bool": return { type: "Yes / No", filter: "Yes or No" };
    case "tristate": return { type: "Yes / No / Unsure", filter: "Yes, No or no answer" };
    case "select": return { type: "Select", filter: "its options" };
    case "phone": return { type: "Phone", filter: "Yes or No: has a value" };
    case "email": return { type: "Email", filter: "Yes or No: has a value" };
    case "url": return { type: "Link", filter: "Yes or No: has a value" };
    case "multiline": return { type: "Long text", filter: "Yes or No: has a value" };
    default: return { type: "Text", filter: "Yes or No: has a value" };
  }
}

interface Row extends FieldDefInput {
  /** Saved keys are locked: renaming one would orphan the values already stored under it. */
  saved: boolean;
  optionsText: string;
}

const toRows = (project: Project): Row[] =>
  project.field_schema.map((field) => ({ ...field, saved: true, optionsText: field.options.join(", ") }));

const parseOptions = (text: string) => [...new Set(text.split(",").map((option) => option.trim()).filter(Boolean))];

export function toSchema(rows: Row[]): FieldDefInput[] {
  return rows.map(({ key, label, type, required, optionsText, source_column, filterable, in_table }) => ({
    key,
    label: label.trim(),
    type,
    required: Boolean(required),
    options: type === "select" ? parseOptions(optionsText) : [],
    source_column: source_column ?? null,
    filterable: Boolean(filterable) && FILTERABLE_FIELD_TYPES.has(type ?? "text"),
    in_table: Boolean(in_table),
  }));
}

/** Store name and address are fixed required fields and are not part of the schema. */
export function SchemaEditor({ project }: { project: Project }) {
  const [rows, setRows] = useState<Row[]>(() => toRows(project));
  const [baseline, setBaseline] = useState(project.version);
  const update = useUpdateProject(project.id);
  const [checking, setChecking] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState<{ label: string; count: number }[] | null>(null);
  const [order, setOrder] = useState<Order>(storedOrder);
  const storeFields = useStoreFields();
  const [builtinOn, setBuiltinOn] = useState<string[]>(() => project.builtin_filters ?? []);
  const chooseOrder = (next: Order) => {
    setOrder(next);
    try {
      window.localStorage.setItem(ORDER_KEY, next);
    } catch {
      // Storage blocked: the choice lasts for this page only.
    }
  };
  if (baseline !== project.version && update.isIdle) {
    // The project changed elsewhere (another tab, import mapping): start again from the server's schema.
    setRows(toRows(project));
    setBuiltinOn(project.builtin_filters ?? []);
    setBaseline(project.version);
  }
  // Built-in details, except one an old project keeps as an extra field under the same key (that one is listed).
  const builtins = (storeFields.data ?? []).filter((spec) => !rows.some((row) => row.key === spec.name));
  // Saved in the drawer's order, only names that can still be filters.
  const builtinFilters = builtins.filter((spec) => builtinOn.includes(spec.name) && builtinFilterable(spec.name)).map((spec) => spec.name);
  const builtinsDirty = JSON.stringify(builtinFilters) !== JSON.stringify(builtins.filter((spec) => (project.builtin_filters ?? []).includes(spec.name)).map((spec) => spec.name));
  const toggleBuiltin = (name: string, on: boolean) =>
    setBuiltinOn((current) => (on ? [...current.filter((other) => other !== name), name] : current.filter((other) => other !== name)));
  const schema = useMemo(() => toSchema(rows), [rows]);
  const errors = useMemo(() => schemaErrors(schema, project.field_schema.map((field) => field.key)), [schema, project.field_schema]);
  const invalid = Object.keys(errors).length > 0;
  const removedSaved = project.field_schema.filter((field) => !rows.some((row) => row.key === field.key));
  const schemaDirty = JSON.stringify(schema) !== JSON.stringify(toSchema(toRows(project)));
  const dirty = schemaDirty || builtinsDirty;

  const patch = (index: number, change: Partial<Row>) =>
    setRows((current) =>
      current.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...change };
        if (!row.saved && change.label !== undefined) {
          next.key = keyFromLabel(change.label, current.filter((_, j) => j !== index).map((other) => other.key));
        }
        return next;
      }),
    );
  const addRow = () =>
    setRows((current) => [
      ...current,
      { key: keyFromLabel("new field", current.map((row) => row.key)), label: "New field", type: "text", required: false,
        options: [], source_column: null, filterable: false, in_table: false, saved: false, optionsText: "" },
    ]);

  const commit = async () => {
    try {
      await update.mutateAsync({
        ...(schemaDirty ? { field_schema: schema } : {}),
        ...(builtinsDirty ? { builtin_filters: builtinFilters } : {}),
        expected_version: project.version,
      });
      setBaseline(project.version + 1);
      setConfirmRemoval(null);
      toast.success("Field schema saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    }
  };

  /** §9 #6: removing a field that stores still hold values for asks first, with the counts. */
  const save = async () => {
    if (removedSaved.length === 0) return commit();
    setChecking(true);
    try {
      const usage = await storesApi.fieldUsage(project.id);
      const inUse = removedSaved
        .map((field) => ({ label: field.label, count: usage[field.key] ?? 0 }))
        .filter((field) => field.count > 0);
      if (inUse.length) setConfirmRemoval(inUse);
      else await commit();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not check field usage");
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card className="gap-4 p-5">
      <SectionTitle
        title="Store fields"
        hint="Every field a store in this project carries: the extra fields of this project, and the built-in store details (contacts, Wi-Fi, installation, site notes…) that sheet columns fill. Store name and address are always required."
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Order of fields" options={ORDERS} value={order} onChange={chooseOrder} />
        {order !== "saved" && (
          <p className="text-xs text-slate-500">Switch to Saved order to rearrange how fields appear in filters, the table and exports.</p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            <tr className="text-left">
              <th className="p-2" title="Label: the name shown in the filters, the table and exports. Key: where the values are stored">
                Label / Key
              </th>
              <th className="p-2">Type</th>
              <th className="p-2">Options (comma-separated)</th>
              <th className="p-2 text-center">Required</th>
              <th className="p-2 text-center" title="Show it in the Stores tab's filter bar and More Filters, under its label">Show in filters</th>
              <th className="p-2 text-center" title="Show it as a sortable column of the stores table">Column</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {displayOrder(rows, builtins, order).map((entry) => {
              if ("spec" in entry) {
                return <BuiltinRow key={`b-${entry.spec.name}`} spec={entry.spec} on={builtinOn.includes(entry.spec.name)} onToggle={toggleBuiltin} />;
              }
              const index = entry.index;
              const row = rows[index]!;
              return (
                <tr key={`${row.saved ? "s" : "n"}-${index}`} className="border-t align-top">
                  <td className="w-full min-w-64 p-2">
                    <Input aria-label={`Label for field ${index + 1}`} value={row.label} onChange={(e) => patch(index, { label: e.target.value })} />
                    <p className="mt-1 truncate px-1 font-mono text-xs text-slate-500" title={row.saved ? "Saved keys cannot change" : "Made from the label"}>
                      {row.key}
                    </p>
                    {errors[index] && (
                      <ul className="mt-1 space-y-0.5 text-xs text-rose-600">
                        {errors[index].map((message) => (
                          <li key={message}>{message}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="p-2">
                    <Select value={row.type} onValueChange={(value) => patch(index, { type: value as FieldType })}>
                      <SelectTrigger aria-label={`Type for ${row.label}`} className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FIELD_TYPES.map((type) => (
                          <SelectItem key={type.value} value={type.value}>
                            {type.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {row.saved && <ValueCheck projectId={project.id} fieldKey={row.key} type={row.type ?? "text"} label={row.label} />}
                  </td>
                  <td className="p-2">
                    <Input
                      aria-label={`Options for ${row.label}`}
                      value={row.optionsText}
                      disabled={row.type !== "select"}
                      placeholder={row.type === "select" ? "Gold, Silver, Bronze" : "—"}
                      onChange={(e) => patch(index, { optionsText: e.target.value })}
                    />
                  </td>
                  <td className="p-2 pt-4 text-center">
                    <Checkbox
                      aria-label={`${row.label} is required`}
                      checked={Boolean(row.required)}
                      onCheckedChange={(checked) => patch(index, { required: checked === true })}
                    />
                  </td>
                  <td className="p-2 pt-4 text-center">
                    <Checkbox
                      aria-label={`Filter by ${row.label}`}
                      title={PRESENCE_FIELD_TYPES.has(row.type ?? "text") ? "Filters by whether the store has a value: Yes or No" : undefined}
                      disabled={!FILTERABLE_FIELD_TYPES.has(row.type ?? "text")}
                      checked={Boolean(row.filterable) && FILTERABLE_FIELD_TYPES.has(row.type ?? "text")}
                      onCheckedChange={(checked) => patch(index, { filterable: checked === true })}
                    />
                  </td>
                  <td className="p-2 pt-4 text-center">
                    <Checkbox
                      aria-label={`Show ${row.label} as a column`}
                      checked={Boolean(row.in_table)}
                      onCheckedChange={(checked) => patch(index, { in_table: checked === true })}
                    />
                  </td>
                  <td className="whitespace-nowrap p-2">
                    {order === "saved" && (
                      <>
                        <Button size="icon" variant="ghost" aria-label={`Move ${row.label} up`} disabled={index === 0}
                          onClick={() => setRows((current) => moveItem(current, index, index - 1))}>
                          <ArrowUp />
                        </Button>
                        <Button size="icon" variant="ghost" aria-label={`Move ${row.label} down`} disabled={index === rows.length - 1}
                          onClick={() => setRows((current) => moveItem(current, index, index + 1))}>
                          <ArrowDown />
                        </Button>
                      </>
                    )}
                    <Button size="icon" variant="ghost" aria-label={`Remove ${row.label}`}
                      onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Text, phone and email fields filter as a simple Yes or No: whether the store has a value in that field. Built-in
        details can only be switched on as filters; their type and options are fixed.
      </p>
      {removedSaved.length > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Removing {removedSaved.map((field) => field.label).join(", ")} hides those values from the Stores tab and CSV
          export. They stay stored, so adding the field back with the same key brings them back.
        </p>
      )}
      <div className="flex justify-between gap-2">
        <Button variant="outline" onClick={addRow}>
          <Plus /> Add field
        </Button>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            disabled={!dirty}
            onClick={() => {
              setRows(toRows(project));
              setBuiltinOn(project.builtin_filters ?? []);
            }}
          >
            Discard
          </Button>
          <Button onClick={save} disabled={!dirty || invalid || update.isPending || checking}>
            {(update.isPending || checking) && <Loader2 className="animate-spin" />} Save fields
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmRemoval !== null}
        title="Remove fields that have values?"
        confirmLabel="Remove and save"
        busy={update.isPending}
        onConfirm={() => void commit()}
        onCancel={() => setConfirmRemoval(null)}
      >
        <ul className="list-disc space-y-0.5 pl-5">
          {confirmRemoval?.map((field) => (
            <li key={field.label}>
              {field.label}: {field.count} {field.count === 1 ? "store has" : "stores have"} a value
            </li>
          ))}
        </ul>
        <p className="mt-2">The values stay stored but are hidden from the Stores tab and the CSV export.</p>
      </ConfirmDialog>
    </Card>
  );
}

/** A built-in store detail: fixed label, key, type and options; only whether it is a filter can change. */
function BuiltinRow({ spec, on, onToggle }: { spec: StoreFieldSpec; on: boolean; onToggle: (name: string, on: boolean) => void }) {
  const { type, filter } = builtinType(spec);
  const always = ALWAYS_FILTERS.has(spec.name);
  const searched = SEARCHED.has(spec.name);
  return (
    <tr className="border-t bg-slate-900/[0.02] align-top">
      <td className="w-full min-w-64 p-2">
        <div className="flex min-h-9 items-center gap-2 px-1">
          <span className="font-medium text-slate-800">{spec.label}</span>
          <span className="rounded bg-slate-900/[0.06] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
            Built-in · {spec.group}
          </span>
        </div>
        <p className="mt-1 truncate px-1 font-mono text-xs text-slate-500" title="Built-in keys cannot change">
          {spec.name}
        </p>
      </td>
      <td className="p-2 pt-4 text-slate-700">{type}</td>
      <td className="p-2 pt-4 text-slate-500">{spec.options.length ? spec.options.join(", ") : "—"}</td>
      <td className="p-2 pt-4 text-center">
        <Checkbox aria-label={`${spec.label} is required`} checked={spec.required} disabled />
      </td>
      <td className="p-2 pt-4 text-center">
        <Checkbox
          aria-label={`Filter by ${spec.label}`}
          title={always ? "Always in the filter bar" : searched ? "Found with the search box" : `Filters by ${filter}`}
          disabled={always || searched}
          checked={always || (!searched && on)}
          onCheckedChange={(checked) => onToggle(spec.name, checked === true)}
        />
      </td>
      <td className="p-2 pt-4 text-center text-slate-400">—</td>
      <td className="p-2" />
    </tr>
  );
}

/** For a saved field set to number or date: how many of the values already stored cannot be read that way (imported
 *  sheets keep text such as "TBD"). Nothing is rewritten; filters skip those values and sorting puts them last. */
function ValueCheck({ projectId, fieldKey, type, label }: { projectId: string; fieldKey: string; type: string; label: string }) {
  const typed = type === "number" || type === "date";
  const check = useQuery({
    queryKey: ["field-check", projectId, fieldKey, type],
    queryFn: () => storesApi.fieldCheck(projectId, fieldKey, type),
    enabled: typed,
    staleTime: 60_000,
  });
  if (!typed || !check.data || check.data.unreadable === 0) return null;
  const { filled, unreadable, examples } = check.data;
  return (
    <p className="mt-1 max-w-56 text-xs text-amber-800" role="status" aria-label={`${label}: values that are not a ${type}`}>
      {unreadable} of {filled} stored values are not a {type}
      {examples.length > 0 && <> (e.g. {examples.map((example) => `"${example}"`).join(", ")})</>}. They stay as they are; filters
      skip them and sorting puts them last.
    </p>
  );
}
