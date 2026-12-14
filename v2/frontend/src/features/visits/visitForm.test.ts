import { describe, expect, it } from "vitest";
import { canEditStoreDetails, formErrors, LOCKED_GROUPS, lockedPatch, lockedValues, formFor, screenOutcomes, screenOutcomesOn, toInput, venueNameOf, visitState } from "@/features/visits/visitForm";
import { makeScreen, makeStop } from "@/test/fixtures";
import type { Category } from "@/lib/api/types";

const TREE: Category[] = [
  { name: "Power Issues", subcategories: ["TV Off"] },
  { name: "Stick / Device Issues", subcategories: ["Stick Replaced With"] },
];

describe("visit form", () => {
  const screen = makeScreen({ id: "s1", stick_number: "ST-1", venue_id: "DD_1" });
  const stop = makeStop({ screens: [screen], fields: { cms_name: "D_005_KIOSK" }, installer_name: "Bo" });

  it("prefills the stick, venue name and installer", () => {
    const form = formFor(stop, screen, { installer: "", manager: "Zoe", date: "2026-11-06" });
    expect(form).toMatchObject({ screen_id: "s1", dd_code: "DD_1", stick_number: "ST-1", venue_name: "D_005_KIOSK", installer: "Bo", dolphin_manager: "Zoe" });
    expect(venueNameOf(makeStop({ fields: {} }))).toBe("");
  });

  it("an Incomplete entry needs only the date, codes and names; blank checks are sent as null", () => {
    const form = { ...formFor(stop, screen, { installer: "Ann", manager: "Zoe", date: "2026-11-06" }), stick_number: "", outcome: "incomplete" as const };
    expect(formErrors(form, TREE)).toEqual({});
    expect(formErrors({ ...form, dolphin_manager: "" }, TREE)).toEqual({ dolphin_manager: "Dolphin Manager is required" });
    expect(formErrors({ ...form, category: "Power Issues" }, TREE)).toEqual({ subcategory: "Subcategory is required" });
    expect(toInput(form, "plan1")).toMatchObject({ network_type: null, latest_apk: null, kiosk_mode: null, dagent_installed: null, category: "" });
    // Done still needs every detail.
    expect(Object.keys(formErrors({ ...form, outcome: "done" }, TREE))).toContain("stick_number");
  });

  it("requires the starred fields and the new number for replacements", () => {
    const form = formFor(stop, screen, { installer: "Ann", manager: "", date: "2026-11-06" });
    expect(Object.keys(formErrors(form, TREE)).sort()).toEqual(
      ["category", "dagent_installed", "dolphin_manager", "kiosk_mode", "latest_apk", "network_type", "subcategory"].sort(),
    );
    const filled = { ...form, dolphin_manager: "Zoe", network_type: "LTE" as const, latest_apk: true, kiosk_mode: false, dagent_installed: true, wifi_ssid: "Back room", category: "Stick / Device Issues", subcategory: "Stick Replaced With" };
    expect(formErrors(filled, TREE)).toEqual({ replaced_with: "Enter the new number" });
    expect(formErrors({ ...filled, replaced_with: "ST-9" }, TREE)).toEqual({});
    expect(formErrors({ ...filled, subcategory: "TV Off" }, TREE).subcategory).toBeTruthy();
    expect(toInput({ ...filled, replaced_with: " ST-9 " }, "plan1")).toMatchObject({ replaced_with: "ST-9", route_plan_id: "plan1", latest_apk: true });
    expect(toInput({ ...filled, subcategory: "TV Off", category: "Power Issues", replaced_with: "left over" }, "").replaced_with).toBe("");
    // The stick's own WiFi is only sent with WiFi; Dagent is the third check.
    expect(toInput(filled, "")).toMatchObject({ dagent_installed: true, wifi_ssid: "" });
    expect(toInput({ ...filled, network_type: "WiFi" }, "").wifi_ssid).toBe("Back room");
  });

  it("sends only the locked fields that changed", () => {
    const store = makeStop({ owner_name: "Sam", onsite_contact_phone: "404", store_ssid: "Shop" });
    const owner = lockedValues(store, LOCKED_GROUPS.owner.map((f) => f.key));
    expect(owner).toEqual({ owner_name: "Sam", owner_phone: "", owner_email: "" });
    expect(lockedPatch(store, { ...owner, owner_name: " Sam ", owner_phone: "555" })).toEqual({ owner_phone: "555" });
    const wifi = lockedValues(store, LOCKED_GROUPS.wifi.map((f) => f.key));
    expect(lockedPatch(store, { ...wifi, store_ssid_password: "pw " })).toEqual({ store_ssid_password: "pw" });
  });

  it("visit state counts sticks visited since the latest plan", () => {
    const screens = [makeScreen({ id: "x" }), makeScreen({ id: "y" })];
    expect(visitState(makeStop({ screens, screen_visits: {}, last_planned_at: "" }))).toBe("none");
    expect(visitState(makeStop({ screens, screen_visits: { x: "2026-11-02" }, last_planned_at: "" }))).toBe("partly");
    expect(visitState(makeStop({ screens, screen_visits: { x: "2026-11-02", y: "2026-11-03" }, last_planned_at: "2026-11-01" }))).toBe("visited");
    expect(visitState(makeStop({ screens, screen_visits: { x: "2026-11-02", y: "2026-11-03" }, last_planned_at: "2026-11-03" }))).toBe("partly");
  });
});

describe("screenOutcomes", () => {
  it("is each screen's latest Done or Incomplete in the plan (newest first)", () => {
    const visits = [
      { screen_id: "s1", route_plan_id: "plan", outcome: "done" as const },
      { screen_id: "s1", route_plan_id: "plan", outcome: "incomplete" as const },
      { screen_id: "s2", route_plan_id: "other", outcome: "done" as const },
      { screen_id: "s3", route_plan_id: "plan", outcome: "" as const },
    ];
    expect([...screenOutcomes(visits, "plan")]).toEqual([["s1", "done"]]);
  });
});

describe("visits off a plan", () => {
  it("counts the screens left Done or Incomplete on the day, from each one's latest entry", () => {
    const outcomes = screenOutcomesOn(
      [
        { screen_id: "s1", visit_date: "2026-11-27", outcome: "done" },
        { screen_id: "s1", visit_date: "2026-11-27", outcome: "incomplete" },
        { screen_id: "s2", visit_date: "2026-11-26", outcome: "done" },
        { screen_id: "s3", visit_date: "2026-11-27", outcome: "" },
      ],
      "2026-11-27",
    );
    expect([...outcomes]).toEqual([["s1", "done"]]);
  });

  it("lets an Operator change screen details only on a route, as the server does", () => {
    expect(canEditStoreDetails(["projects.edit"], { route_plan_id: "" })).toBe(true);
    expect(canEditStoreDetails(["visits.log"], { route_plan_id: "" })).toBe(false);
    expect(canEditStoreDetails(["visits.log"], { route_plan_id: "plan1" })).toBe(true);
    expect(canEditStoreDetails(["projects.view"], { route_plan_id: "plan1" })).toBe(false);
  });
});
