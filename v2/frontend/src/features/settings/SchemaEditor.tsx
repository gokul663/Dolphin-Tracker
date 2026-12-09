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
import type { FieldDefInput, FieldType, Project } from "@/lib/api/types";
import { FIELD_TYPES, keyFromLabel, moveItem, schemaErrors } from "@/lib/validation/fields";
import { FILTERABLE_FIELD_TYPES, PRESENCE_FIELD_TYPES } from "@/features/stores/filters";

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
  if (baseline !== project.version && update.isIdle) {
    // The project changed elsewhere (another tab, import mapping): start again from the server's schema.
    setRows(toRows(project));
    setBaseline(project.version);
  }
  const schema = useMemo(() => toSchema(rows), [rows]);
  const errors = useMemo(() => schemaErrors(schema, project.field_schema.map((field) => field.key)), [schema, project.field_schema]);
  const invalid = Object.keys(errors).length > 0;
  const removedSaved = project.field_schema.filter((field) => !rows.some((row) => row.key === field.key));
  const dirty = JSON.stringify(schema) !== JSON.stringify(toSchema(toRows(project)));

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
      await update.mutateAsync({ field_schema: schema, expected_version: project.version });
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
        hint="Store name and address are always required. These are the extra fields every store in this project carries."
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            <tr className="text-left">
              <th className="p-2" title="The name shown in the filters, the table and exports">Label</th>
              <th className="p-2">Key</th>
              <th className="p-2">Type</th>
              <th className="p-2">Options (comma-separated)</th>
              <th className="p-2 text-center">Required</th>
              <th className="p-2 text-center" title="Show it in the Stores tab's filter bar and More Filters, under its label">Show in filters</th>
              <th className="p-2 text-center" title="Show it as a sortable column of the stores table">Column</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.saved ? "s" : "n"}-${index}`} className="border-t align-top">
                <td className="p-2">
                  <Input aria-label={`Label for field ${index + 1}`} value={row.label} onChange={(e) => patch(index, { label: e.target.value })} />
                  {errors[index] && (
                    <ul className="mt-1 space-y-0.5 text-xs text-rose-600">
                      {errors[index].map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="p-2 pt-4 font-mono text-xs text-slate-500" title={row.saved ? "Saved keys cannot change" : undefined}>
                  {row.key}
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
                  <Button size="icon" variant="ghost" aria-label={`Move ${row.label} up`} disabled={index === 0}
                    onClick={() => setRows((current) => moveItem(current, index, index - 1))}>
                    <ArrowUp />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Move ${row.label} down`} disabled={index === rows.length - 1}
                    onClick={() => setRows((current) => moveItem(current, index, index + 1))}>
                    <ArrowDown />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Remove ${row.label}`}
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Text, phone and email fields filter as a simple Yes or No: whether the store has a value in that field.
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
          <Button variant="ghost" disabled={!dirty} onClick={() => setRows(toRows(project))}>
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
