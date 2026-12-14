import { downloadFile, fetchText } from "@/lib/api/client";
import { storesApi } from "@/lib/api/resources";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { useCan } from "@/lib/auth/me";
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ClipboardCopy, Download, Plus, Search, Upload, X } from "lucide-react";
import { AddStoreDialog } from "@/features/stores/AddStoreDialog";
import { ImportWizard } from "@/features/imports/ImportWizard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { storeExportUrl, useStoreSuggestions } from "@/features/stores/api";
import { addressLine } from "@/features/stores/details";
import type { StoreFilters } from "@/lib/api/resources";
import type { Project, Stop } from "@/lib/api/types";
import { useShallow } from "zustand/react/shallow";
import { useStoresUi } from "@/stores/ui";
import { anyFacet, anyField, anyNumber, anyRange, FACET_LABELS, fieldChipLabel, nearChipLabel, numberChipLabel, optionLabel, rangeChipLabel } from "@/features/stores/filters";
import { activeFieldKeys, DATE_RANGES, NO_RANGE, NUMBER_FILTERS, numberActive, rangeActive, type Facet } from "@/stores/ui";
import { cn } from "@/lib/utils";
import { useFilterFields } from "@/features/stores/useFilterFields";

/** "Only stores in map view", then the ways in and out, for the status line above the search and filters: add one
 *  store by hand, upload a sheet of them (the sheets themselves are listed in Settings), export the list as CSV. */
export function StoresListActions({ project, filters, onAdded }: { project: Project; filters: StoreFilters; onAdded?: (uid: string) => void }) {
  const onlyInView = useStoresUi((state) => state.onlyInView);
  const setOnlyInView = useStoresUi((state) => state.setOnlyInView);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const canEdit = useCan("projects.edit"); // add a store, upload a sheet
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="flex items-center gap-1.5">
        <Checkbox id="only-in-view" checked={onlyInView} onCheckedChange={(checked) => setOnlyInView(checked === true)} />
        <Label htmlFor="only-in-view" className="text-xs">
          Only stores in map view
        </Label>
      </div>
      <div className="flex items-center gap-1.5">
        {canEdit && (
          <>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus /> Add store
        </Button>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <Upload /> Upload sheet
        </Button>
          </>
        )}
        <ExportMenu project={project} filters={filters} />
      </div>
      <AddStoreDialog project={project} open={adding} onClose={() => setAdding(false)} onAdded={onAdded} />
      {importing && <ImportWizard open appendTo={project} onClose={() => setImporting(false)} />}
    </div>
  );
}

const failed = (fallback: string) => (error: unknown) => toast.error(error instanceof Error ? error.message : fallback);

/** Exports of what the filters keep, in the list's order: one row per store, or one row per screen (DD code) with
 *  its store's details repeated, as a file or copied to paste into a spreadsheet. In the Screens view the status,
 *  DD code and size filters pick the screens themselves, as the table shows them. */
function ExportMenu({ project, filters }: { project: Project; filters: StoreFilters }) {
  const byScreen = useStoresUi((state) => state.unit === "screens");
  const [copying, setCopying] = useState(false);
  const screensCsv = () =>
    void downloadFile(storesApi.exportScreensUrl(project.id, filters, byScreen), `${project.name}_screens.csv`).catch(failed("Could not download"));
  const copyScreens = async () => {
    setCopying(true);
    try {
      const pending = fetchText(storesApi.exportScreensUrl(project.id, filters, byScreen, "tsv"));
      // Safari allows a clipboard write only within the click: hand it the item now, its text when it arrives.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        const blob = pending.then((body) => new Blob([body], { type: "text/plain" }));
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      } else await navigator.clipboard.writeText(await pending);
      const text = await pending;
      const rows = Math.max(0, text.trimEnd().split("\n").length - 1);
      toast.success(`Copied ${rows} ${rows === 1 ? "row" : "rows"}: paste into a spreadsheet`);
    } catch (error) {
      failed("Could not copy")(error);
    } finally {
      setCopying(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Export">
          <Download /> Export <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-slate-500">Everything the filters keep</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void downloadFile(storeExportUrl(project.id, filters), `${project.name}_stores.csv`).catch(failed("Could not download"))}>
          <Download /> Stores CSV <span className="ml-auto text-xs text-slate-500">a row per store</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={screensCsv}>
          <Download /> Screens CSV <span className="ml-auto text-xs text-slate-500">a row per DD code</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={copying} onSelect={() => void copyScreens()}>
          <ClipboardCopy /> {copying ? "Copying…" : "Copy screens"} <span className="ml-auto text-xs text-slate-500">to paste</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The search (ExtID, name, address, with the closest stores as you type) and the filter dropdowns (`children`);
 *  under them, while anything narrows the list, one chip per active filter (each with its own ×) and Clear all. */
export function StoresToolbar({
  project,
  filters: _filters,
  children,
  onPick,
}: {
  project: Project;
  filters: StoreFilters;
  children?: ReactNode;
  /** Open a store picked from the search suggestions (the Stores tab); without it, picking searches its name. */
  onPick?: (uid: string) => void;
}) {
  const filterSchema = useFilterFields(project);
  // Only the slices the toolbar shows: hover, selection and map bounds never re-render it.
  const ui = useStoresUi(
    useShallow((state) => ({
      search: state.search,
      facets: state.facets,
      onlyInView: state.onlyInView,
      setSearch: state.setSearch,
      needsAttention: state.needsAttention,
      setNeedsAttention: state.setNeedsAttention,
      setOnlyInView: state.setOnlyInView,
      toggleFacet: state.toggleFacet,
      clearFilters: state.clearFilters,
      ranges: state.ranges,
      setRange: state.setRange,
      numbers: state.numbers,
      setNumber: state.setNumber,
      fields: state.fields,
      setFieldFilter: state.setFieldFilter,
      near: state.near,
      setNear: state.setNear,
    })),
  );
  const [draft, setDraft] = useState(ui.search);
  useEffect(() => setDraft(ui.search), [ui.search]);
  useEffect(() => {
    const timer = window.setTimeout(() => draft !== ui.search && ui.setSearch(draft), 250);
    return () => window.clearTimeout(timer);
  }, [draft]); // only the draft drives the debounce; `ui` is the stable store
  const active = ui.search || anyFacet(ui.facets) || anyRange(ui.ranges) || anyNumber(ui.numbers) || anyField(ui.fields) || ui.near || ui.onlyInView || ui.needsAttention;

  // Everything narrowing the list, one chip each: the search text, every picked filter value (also the ones
  // without a drop-down, set from a link or a header bubble), and the two switches.
  const chips: { key: string; label: string; onRemove: () => void }[] = [
    ...(ui.search ? [{ key: "q", label: `Search: ${ui.search}`, onRemove: () => { setDraft(""); ui.setSearch(""); } }] : []),
    ...(Object.keys(ui.facets) as Facet[]).flatMap((facet) =>
      ui.facets[facet].map((value) => ({
        key: `${facet}:${value}`,
        label: `${FACET_LABELS[facet]}: ${optionLabel(facet, value) || "(blank)"}`,
        onRemove: () => ui.toggleFacet(facet, value),
      })),
    ),
    ...DATE_RANGES.filter((name) => rangeActive(ui.ranges[name])).map((name) => ({
      key: `range:${name}`,
      label: rangeChipLabel(name, ui.ranges[name]),
      onRemove: () => ui.setRange(name, NO_RANGE),
    })),
    ...NUMBER_FILTERS.filter((name) => numberActive(ui.numbers[name])).map((name) => ({
      key: `number:${name}`,
      label: numberChipLabel(name, ui.numbers[name]),
      onRemove: () => ui.setNumber(name, { ...ui.numbers[name], value: "" }),
    })),
    ...activeFieldKeys(ui.fields).map((key) => ({
      key: `field:${key}`,
      label: fieldChipLabel(filterSchema.find((field) => field.key === key)?.label ?? key, ui.fields[key]!),
      onRemove: () => ui.setFieldFilter(key, null),
    })),
    ...(ui.near ? [{ key: "near", label: nearChipLabel(ui.near), onRemove: () => ui.setNear(null) }] : []),
    ...(ui.onlyInView ? [{ key: "view", label: "Only stores in map view", onRemove: () => ui.setOnlyInView(false) }] : []),
  ];

  return (
    <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-1.5">
      <StoreSearch projectId={project.id} value={draft} onChange={setDraft} onPick={(stop) => (onPick ? onPick(stop.uid) : setDraft(stop.store_name))} />
      {children}
    </div>
    {active ? (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Active filters">
      <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Filtered by</span>
      {chips.map((chip) => (
        <span key={chip.key} className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-brand">
          {chip.label}
          <button type="button" aria-label={`Remove ${chip.label}`} onClick={chip.onRemove} className="rounded-full p-0.5 hover:bg-brand/20">
            <X size={12} />
          </button>
        </span>
      ))}
      {ui.needsAttention && (
        <Button
          size="sm"
          variant="outline"
          className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
          aria-pressed
          onClick={() => ui.setNeedsAttention(false)}
          title="Showing only stores that need attention: no name, an unverified address, or Completed but not in the CMS data"
        >
          <AlertTriangle /> Needs attention <X />
        </Button>
      )}
      <Button variant="ghost" size="sm" className="h-7" onClick={ui.clearFilters}>
        <X /> Clear all
      </Button>
    </div>
    ) : null}
    </div>
  );
}

/** The search box: ExtID, store name or address. As you type, the five closest stores drop down; Enter (or just
 *  pausing) filters the list by the text instead. */
function StoreSearch({
  projectId,
  value,
  onChange,
  onPick,
}: {
  projectId: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (stop: Stop) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const needle = value.trim();
  const suggestions = useStoreSuggestions(projectId, open ? needle : "");
  const items = suggestions.data?.items ?? [];
  const pick = (stop: Stop) => {
    setOpen(false);
    setActive(-1);
    onPick(stop);
  };
  return (
    <div className="relative w-72 shrink-0">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <Input
        role="combobox"
        aria-label="Search stores"
        aria-expanded={open && items.length > 0}
        aria-controls="store-suggestions"
        aria-autocomplete="list"
        placeholder="Search ExtID, store name or address…"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)} // let a click on a suggestion land first
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setActive((index) => Math.min(index + 1, items.length - 1));
          else if (event.key === "ArrowUp") setActive((index) => Math.max(index - 1, -1));
          else if (event.key === "Escape") setOpen(false);
          else if (event.key === "Enter") {
            if (active >= 0 && items[active]) pick(items[active]!);
            else setOpen(false);
          } else return;
          event.preventDefault();
        }}
        className="h-8 pl-9 text-sm"
      />
      {open && needle.length > 0 && items.length > 0 && (
        <ul id="store-suggestions" role="listbox" aria-label="Closest stores" className="absolute left-0 right-0 top-9 z-30 overflow-hidden rounded-md border bg-white py-1 shadow-lg">
          {items.map((stop, index) => (
            <li
              key={stop.uid}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(stop)}
              onMouseEnter={() => setActive(index)}
              className={cn("cursor-pointer px-3 py-1.5 text-sm", index === active ? "bg-sky-50" : "hover:bg-slate-50")}
            >
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-[11px] text-slate-500">{stop.external_id || stop.display_id}</span>
                <span className="truncate font-medium text-slate-800">{stop.device?.store_name || stop.store_name}</span>
              </span>
              <span className="block truncate text-xs text-slate-500">{addressLine(stop)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
