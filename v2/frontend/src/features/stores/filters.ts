/** Filter bar logic (STORE-MODEL §5). Pure. */
import type { StoreFilters } from "@/lib/api/resources";
import type { FieldDef, FilterOption, Project, ScreenStatus, StoreFieldSpec, StoreFilterOptions } from "@/lib/api/types";
import { BUCKET_LABEL, STATUS_META, storeStatusLabel, type StatusBucket } from "@/lib/status";
import {
  activeFieldKeys, comparisonParam, DATE_RANGES, fieldFilterParams, isRelative, NUMBER_FILTERS, numberActive, rangeActive,
  type FieldFilter, type FieldFilters, type Presence,
  type CompareOp, type DateRange, type DateRangeFilter, type DateRanges, type DayRange, type Facet, type FacetSelection,
  type Nearby, type NumberComparison, type NumberFilter, type NumberFilters,
} from "@/stores/ui";

/** Filter names in Title Case, written out here (not CSS `capitalize`) so DMA, DD, PA and ExtID stay as they are. */
export const FACET_LABELS: Record<Facet, string> = {
  bucket: "Status Group",
  status: "Status",
  install_type: "Install Type",
  mount: "Mount",
  fulfilled: "Screens Done",
  review: "Review Notes",
  route: "Route",
  visit: "Visits",
  technician: "Technician",
  pa: "PA",
  state: "State",
  city: "City",
  dma: "DMA",
  venue_type: "Venue Type",
  dd_code: "DD Code",
  screen_size: "Screen Size",
  committed_over_installed: "Committed > Installed",
  installer: "Installer",
  tag: "Tag",
};

export const NUMBER_LABELS: Record<NumberFilter, string> = {
  screens_committed: "Screens Committed",
  screens_installed: "Screens Installed",
  mounts_needed: "Mounts Needed",
  mounts_installed: "Mounts Installed",
};

/** The operators: the symbol on the button and in the chip, the full name for screen readers. */
export const COMPARE_LABELS: Record<CompareOp, { symbol: string; name: string }> = {
  gt: { symbol: ">", name: "Higher than" },
  lt: { symbol: "<", name: "Lower than" },
  eq: { symbol: "=", name: "Equal to" },
};

/** "Screens Committed > 2". */
export const numberChipLabel = (name: NumberFilter, comparison: NumberComparison) =>
  `${NUMBER_LABELS[name]} ${COMPARE_LABELS[comparison.op].symbol} ${Number(comparison.value)}`;

export const RANGE_LABELS: Record<DateRangeFilter, string> = {
  first_registered: "First Registration Date",
  last_registered: "Last Registration Date",
};

/** The choice in words: "Today", "Last 7 Days", "Last 2 Weeks", "2026-01-01 – 2026-03-31", "From …", "Until …". */
export function rangeText(range: DateRange): string {
  if (isRelative(range)) {
    if (range.unit === "days" && range.n === 1) return "Today";
    return `Last ${range.n} ${range.unit === "weeks" ? (range.n === 1 ? "Week" : "Weeks") : "Days"}`;
  }
  return range.from && range.to ? `${range.from} – ${range.to}` : range.from ? `From ${range.from}` : `Until ${range.to}`;
}

/** "First Registration Date: Last 7 Days". */
export function rangeChipLabel(name: DateRangeFilter, range: DateRange): string {
  return `${RANGE_LABELS[name]}: ${rangeText(range)}`;
}

/** A day of the user's local calendar as YYYY-MM-DD. */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The concrete days a range stands for on `today`, both inclusive, on the user's local calendar. "Last N days" is
 *  today and the N − 1 days before it, so "Today" (the last 1 day) is today only and "Last 7 Days" is today and the 6
 *  days before; "Last N weeks" is the last 7 × N days the same way. An absolute range is returned as it is. */
export function resolveRange(range: DateRange, today: Date): DayRange {
  if (!isRelative(range)) return range;
  const days = range.n * (range.unit === "weeks" ? 7 : 1);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
  return { from: localDay(start), to: localDay(today) };
}

/** The field types that can be filters (Settings offers the switch only for these). */
export const FILTERABLE_FIELD_TYPES: ReadonlySet<string> = new Set(["number", "date", "select", "text", "phone", "email"]);
/** Field types filtered by a simple yes / no: does the store have a value? Their contents are searched, not filtered. */
export const PRESENCE_FIELD_TYPES: ReadonlySet<string> = new Set(["text", "phone", "email"]);
/** The project's fields offered in More Filters, in the schema's order. */
export const filterableFields = (schema: readonly FieldDef[]) => schema.filter((field) => field.filterable && FILTERABLE_FIELD_TYPES.has(field.type));

/** Built-in store details that already have a filter of their own in the bar, or are found with the search box: Settings
 *  lists them but offers no switch (as backend domain/builtin_filters.py). */
export const ALWAYS_FILTERS: ReadonlySet<string> = new Set(["state", "city", "dma", "venue_type", "pa", "install_type"]);
export const SEARCHED: ReadonlySet<string> = new Set(["external_id", "store_name", "addr"]);
export const builtinFilterable = (name: string) => !ALWAYS_FILTERS.has(name) && !SEARCHED.has(name);

/** A built-in store detail as the filters see it, the same way the server reads it: text, phone, email and URL as
 *  Yes / No (has a value), a yes/no or checklist question as Yes / No / no value, a count as a number, the sign-up
 *  date as a day range, outlet status by its options. */
export function builtinFieldDef(spec: StoreFieldSpec): FieldDef {
  const type: FieldDef["type"] =
    spec.name === "source_date" ? "date"
    : spec.kind === "int" ? "number"
    : spec.kind === "bool" || spec.kind === "tristate" || spec.kind === "select" ? "select"
    : spec.kind === "phone" ? "phone"
    : spec.kind === "email" ? "email"
    : "text";
  const options = spec.kind === "bool" || spec.kind === "tristate" ? ["Yes", "No"] : spec.kind === "select" ? spec.options : [];
  return { key: spec.name, label: spec.label, type, required: false, options, source_column: null, filterable: true, in_table: false };
}

/** Every field the project filters on: its extra fields marked Filter, then the built-in details switched on in
 *  Settings (registry order). An extra field with a built-in's key (an old project's) wins. */
export function filterFields(project: Pick<Project, "field_schema" | "builtin_filters">, specs: readonly StoreFieldSpec[] | undefined): FieldDef[] {
  const extra = filterableFields(project.field_schema);
  const keys = new Set(project.field_schema.map((field) => field.key));
  const on = new Set(project.builtin_filters ?? []);
  const builtins = (specs ?? []).filter((spec) => on.has(spec.name) && builtinFilterable(spec.name) && !keys.has(spec.name)).map(builtinFieldDef);
  return [...extra, ...builtins];
}

/** A yes / no field filter's two choices with their counts (the server sends "yes" and "no"). */
export function presenceOptions(options: FilterOption[] | undefined): { value: Presence; text: string; count: number | undefined }[] {
  const count = (value: Presence) => options?.find((option) => option.value === value)?.count;
  return [
    { value: "yes", text: "Yes, has a value", count: count("yes") },
    { value: "no", text: "No value", count: count("no") },
  ];
}

/** "Visits > 5", "Opened: Last 7 Days", "Region: North" / "Region (2)", "Notes: Yes". */
export function fieldChipLabel(label: string, filter: FieldFilter): string {
  if (filter.kind === "presence") return `${label}: ${filter.value === "yes" ? "Yes" : "No"}`;
  if (filter.kind === "number") return `${label} ${COMPARE_LABELS[filter.op].symbol} ${filter.value}`;
  if (filter.kind === "date") return `${label}: ${rangeText(filter.range)}`;
  if (filter.values.length === 1) return `${label}: ${filter.values[0] || "(no value)"}`;
  return `${label} (${filter.values.length})`;
}

/** "Within 10 mi of 1 Main St, Atlanta, GA". */
export const nearChipLabel = (near: Nearby) => `Within ${near.radius} mi of ${near.address || `${near.lat.toFixed(4)}, ${near.lng.toFixed(4)}`}`;

export function optionLabel(facet: Facet, value: string): string {
  if (facet === "status") return value in STATUS_META ? storeStatusLabel(value as ScreenStatus) : value; // a store's status
  if (facet === "bucket") return BUCKET_LABEL[value as StatusBucket] ?? value;
  if (facet === "technician" && value === "") return "No technician";
  if (facet === "installer" && value === "") return "Unassigned";
  if (facet === "tag" && value === "") return "No tag";
  return value;
}

/** The server's values for a filter. "No technician" alone is nothing to choose from: a project where nobody is
 *  assigned shows the Technician filter greyed out ("no values"). */
function listedOptions(options: StoreFilterOptions | undefined, facet: Facet): FilterOption[] {
  const listed = options?.[facet] ?? [];
  return facet === "technician" && listed.every((option) => option.value.trim() === "") ? [] : listed;
}

/** The server's options, plus any selected value it no longer lists (so it can still be unticked), at count 0. */
export function facetOptions(options: StoreFilterOptions | undefined, facet: Facet, selected: string[]): FilterOption[] {
  const listed = listedOptions(options, facet);
  const missing = selected.filter((value) => !listed.some((option) => option.value === value));
  return [...listed, ...missing.map((value) => ({ value, count: 0 }))];
}

/** A filter with nothing to choose is greyed out ("no values"), unless something is still selected in it. */
export function facetDisabled(options: StoreFilterOptions | undefined, facet: Facet, selected: string[]): boolean {
  return options !== undefined && listedOptions(options, facet).length === 0 && selected.length === 0;
}

export function facetSummary(facet: Facet, selected: string[]): string {
  if (selected.length === 0) return FACET_LABELS[facet];
  if (selected.length === 1) return `${FACET_LABELS[facet]}: ${optionLabel(facet, selected[0] as string)}`;
  return `${FACET_LABELS[facet]} (${selected.length})`;
}

/** The API query for the current selection: the facets, the search, and (when set) the day ranges, the number
 *  comparisons and Nearby. Relative day ranges become dates as of `today` (injected by tests). */
export function toStoreFilters(
  facets: FacetSelection,
  search: string,
  needsAttention = false,
  more: { ranges?: DateRanges; near?: Nearby | null; numbers?: NumberFilters; fields?: FieldFilters; today?: Date } = {},
): StoreFilters {
  const ranges: StoreFilters = {};
  for (const name of DATE_RANGES) {
    const chosen = more.ranges?.[name];
    if (!chosen || !rangeActive(chosen)) continue;
    const range = resolveRange(chosen, more.today ?? new Date());
    if (range.from) ranges[`${name}_from`] = range.from;
    if (range.to) ranges[`${name}_to`] = range.to;
  }
  for (const name of NUMBER_FILTERS) {
    const value = more.numbers ? comparisonParam(more.numbers[name]) : null;
    if (value) ranges[name] = value;
  }
  const today = more.today ?? new Date();
  const field = Object.entries(more.fields ?? {}).flatMap(([key, filter]) => fieldFilterParams(key, filter, (range) => resolveRange(range, today)));
  if (field.length) ranges.field = field;
  const near = more.near ? { near_lat: more.near.lat, near_lng: more.near.lng, radius_miles: more.near.radius } : {};
  return {
    ...facets, status: facets.status as ScreenStatus[], bucket: facets.bucket as StatusBucket[], q: search,
    ...(needsAttention ? { needs_attention: true } : {}), ...ranges, ...near,
  };
}

export const anyRange = (ranges: DateRanges) => DATE_RANGES.some((name) => rangeActive(ranges[name]));

export const anyField = (fields: FieldFilters) => activeFieldKeys(fields).length > 0;

export const anyNumber = (numbers: NumberFilters) => NUMBER_FILTERS.some((name) => numberActive(numbers[name]));

export const anyFacet = (facets: FacetSelection) => Object.values(facets).some((values) => values.length > 0);
