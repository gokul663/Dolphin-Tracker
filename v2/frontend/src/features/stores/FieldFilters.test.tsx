import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { StoresFullPage } from "@/features/stores/StoresFullPage";
import { mockApi, renderWithProviders } from "@/test/render";
import { makeSummary } from "@/test/fixtures";
import { fieldChipLabel, filterFields, toStoreFilters } from "@/features/stores/filters";
import { STORE_FIELDS_FOR_TESTS } from "@/test/storeFields";
import type { FieldDef } from "@/lib/api/types";
import { fieldFiltersFromParams, fieldFilterParams, NO_FACETS, useStoresUi, viewFromParams, viewToParams } from "@/stores/ui";

const field = (key: string, label: string, type: FieldDef["type"], more: Partial<FieldDef> = {}): FieldDef => ({
  key, label, type, required: false, options: [], source_column: null, filterable: true, in_table: false, ...more,
});
const SCHEMA: FieldDef[] = [
  field("visits", "Visits", "number"),
  field("opened", "Opened", "date"),
  field("region", "Region", "select", { options: ["North", "South"] }),
  field("memo", "Memo", "text", { filterable: false }),
];

const OPTIONS = {
  status: [], installer: [], pa: [], state: [], city: [], dma: [], venue_type: [], dd_code: [], screen_size: [], route: [],
  visit: [], bucket: [], install_type: [], technician: [], mount: [], fulfilled: [], review: [], committed_over_installed: [],
  tag: [], fields: { region: [{ value: "North", count: 2 }, { value: "South", count: 0 }, { value: "", count: 1 }] },
};

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function renderMap(query = "") {
  const api = mockApi({
    "GET /api/projects/p1": () => makeSummary({ field_schema: SCHEMA }),
    "GET /api/projects/p1/stores/pins": () => [],
    "GET /api/projects/p1/stores/filters": () => OPTIONS,
    "GET /api/projects/p1/stores/by-state": () => [],
    "GET /api/config/maps": () => ({ google_maps_browser_key: "" }),
  });
  renderWithProviders(
    <>
      <StoresFullPage view="map" />
      <Where />
    </>,
    { path: "/projects/:projectId/:view", route: `/projects/p1/map${query ? `?${query}` : ""}` },
  );
  return api;
}

const lastOverview = (calls: ReturnType<typeof mockApi>["calls"]) =>
  [...calls].reverse().find((call) => call.url.pathname.endsWith("/overview"))!.url.searchParams;

beforeEach(() => {
  useStoresUi.setState({ projectId: null });
  window.localStorage.clear();
});

describe("extra-field filters", () => {
  it("built-in store details switched on in Settings filter like extra fields of their kind", () => {
    const specs = STORE_FIELDS_FOR_TESTS;
    const fields = filterFields({ field_schema: SCHEMA, builtin_filters: ["installation_notes", "spot_visible", "committed_dolphin_screens", "state"] }, specs);
    const byKey = Object.fromEntries(fields.map((field) => [field.key, field]));
    expect(byKey.installation_notes).toMatchObject({ label: "Installation comments", type: "text" });
    expect(byKey.spot_visible).toMatchObject({ type: "select", options: ["Yes", "No"] });
    expect(byKey.committed_dolphin_screens).toMatchObject({ type: "number" });
    expect(byKey.state).toBeUndefined(); // State has a filter of its own
    expect(byKey.memo).toBeUndefined(); // an extra field not marked Filter
  });

  it("filter a text field by a simple yes / no: has a value or not", () => {
    expect(fieldFilterParams("memo", { kind: "presence", value: "yes" })).toEqual(["memo:has:yes"]);
    expect(fieldFiltersFromParams(["memo:has:no", "notes:has:maybe"])).toEqual({ memo: { kind: "presence", value: "no" } });
    expect(fieldChipLabel("Memo", { kind: "presence", value: "no" })).toBe("Memo: No");
  });

  it("go to the API as key:op:value, dates resolved, and round-trip through a link (relative dates stay relative)", () => {
    const fields = {
      visits: { kind: "number" as const, op: "gt" as const, value: "2.5" },
      opened: { kind: "date" as const, range: { kind: "last" as const, n: 7, unit: "days" as const } },
      region: { kind: "select" as const, values: ["North", ""] },
    };
    const filters = toStoreFilters(NO_FACETS, "", false, { fields, today: new Date(2026, 11, 4) });
    expect(filters.field).toEqual(["visits:gt:2.5", "opened:from:2026-11-28", "opened:to:2026-12-04", "region:is:North", "region:is:"]);
    const params = viewToParams({ search: "", facets: NO_FACETS, unit: "locations", fields });
    expect(params.getAll("field")).toEqual(["visits:gt:2.5", "opened:last:7d", "region:is:North", "region:is:"]);
    expect(viewFromParams(params).fields).toEqual(fields);
    // An absolute range, and anything malformed skipped.
    expect(fieldFiltersFromParams(["opened:from:2025-01-01", "opened:to:2025-02-01", "visits:gt:abc", "Bad:gt:1"])).toEqual({
      opened: { kind: "date", range: { from: "2025-01-01", to: "2025-02-01" } },
    });
    expect(fieldFilterParams("visits", { kind: "number", op: "eq", value: "" })).toEqual([]); // off until a number
  });

  it("More Filters lists the project's filterable fields by type, and each choice reaches the list, map and link", async () => {
    const api = renderMap();
    await userEvent.click(await screen.findByRole("button", { name: /^More Filters/ }));
    const panel = await screen.findByRole("dialog", { name: "More Filters" });
    await userEvent.click(within(panel).getByRole("button", { name: /^Store Fields/ }));
    const section = within(panel).getByRole("region", { name: /^Store Fields/ });
    expect(within(section).queryByText("Memo")).toBeNull(); // text: not a filter

    await userEvent.type(within(section).getByLabelText("Visits: number"), "10");
    await waitFor(() => expect(lastOverview(api.calls).getAll("field")).toEqual(["visits:gt:10"]));

    await userEvent.click(within(section).getByRole("checkbox", { name: "Region: North" }));
    await userEvent.click(within(section).getByRole("checkbox", { name: "Region: (no value)" }));
    await waitFor(() => expect(lastOverview(api.calls).getAll("field")).toEqual(["visits:gt:10", "region:is:North", "region:is:"]));
    expect(screen.getByTestId("where").textContent).toContain("field=region%3Ais%3ANorth");
    expect(screen.getByRole("button", { name: "Remove Region (2)" })).toBeTruthy(); // its chip
    // They are in the bar too, under their labels, so the More Filters badge does not count them.
    const bar = screen.getByRole("group", { name: "Filters" });
    expect(within(bar).getByRole("button", { name: "Visits > 10" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Region (2)" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Opened" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /Memo/ })).toBeNull();
    expect(screen.getByRole("button", { name: "More Filters" })).toBeTruthy();
  });

  it("a field marked Filter is set from its button in the bar", async () => {
    const api = renderMap();
    const bar = await screen.findByRole("group", { name: "Filters" });
    await userEvent.click(await within(bar).findByRole("button", { name: "Visits" }));
    await userEvent.type(await screen.findByLabelText("Visits: number"), "4");
    await waitFor(() => expect(lastOverview(api.calls).getAll("field")).toEqual(["visits:gt:4"]));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(bar).getByRole("button", { name: "Region" }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: /South/ }));
    await waitFor(() => expect(lastOverview(api.calls).getAll("field")).toEqual(["visits:gt:4", "region:is:South"]));
  });

  it("a link with field filters opens with them set", async () => {
    const api = renderMap("field=visits%3Alt%3A3");
    await waitFor(() => expect(lastOverview(api.calls).getAll("field")).toEqual(["visits:lt:3"]));
    expect(screen.getByRole("button", { name: "Remove Visits < 3" })).toBeTruthy();
  });
});
