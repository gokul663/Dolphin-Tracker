/** A visit's log entry for one screen (ROUTE-PLANNER §5, §5.1): the rules, pure, so they are unit-tested. */
import type { Category, NetworkType, Screen, Stop, Visit, VisitInput } from "@/lib/api/types";

/** Subcategories that need the new stick or screen number (mirrors domain/lists.REPLACED_WITH_SUBCATEGORIES). */
export const REPLACED_WITH = new Set(["screen replaced with", "Stick Replaced With"]);
export const NETWORK_TYPES: NetworkType[] = ["WiFi", "Ethernet", "LTE"];

export interface VisitForm {
  screen_id: string;
  visit_date: string;
  dd_code: string;
  venue_name: string;
  stick_number: string;
  installer: string;
  dolphin_manager: string;
  network_type: NetworkType | "";
  latest_apk: boolean | null;
  kiosk_mode: boolean | null;
  dagent_installed: boolean | null;
  /** Another WiFi this stick is on (only with WiFi): blank = the store's own. */
  wifi_ssid: string;
  wifi_password: string;
  category: string;
  subcategory: string;
  replaced_with: string;
  comments: string;
  /** What the visit left this screen as, in its plan ("" outside a plan's store window). */
  outcome: "" | "done" | "incomplete";
}

/** The sheet's "CMS NAME" column lands in the extra fields; it is the venue name the portal asks for. */
export function venueNameOf(stop: Pick<Stop, "fields">): string {
  const fields = stop.fields ?? {};
  for (const key of ["cms_name", "venue_name", "cms"]) {
    const value = fields[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function formFor(stop: Stop, screen: Screen, defaults: { installer: string; manager: string; date: string }): VisitForm {
  return {
    screen_id: screen.id,
    visit_date: defaults.date,
    dd_code: screen.venue_id,
    venue_name: venueNameOf(stop),
    stick_number: screen.stick_number,
    installer: defaults.installer || stop.installer_name || "",
    dolphin_manager: defaults.manager,
    network_type: "",
    latest_apk: null,
    kiosk_mode: null,
    dagent_installed: null,
    wifi_ssid: "",
    wifi_password: "",
    category: "",
    subcategory: "",
    replaced_with: "",
    comments: "",
    outcome: "",
  };
}

/** Required on every entry. */
const REQUIRED: [keyof VisitForm, string][] = [
  ["visit_date", "Date"],
  ["dd_code", "DD_Code"],
  ["venue_name", "Venue Name"],
  ["installer", "Technician"],
  ["dolphin_manager", "Dolphin Manager"],
];
/** Required too, except when the screen is left Incomplete (the install may not have got that far). */
const DETAILS: [keyof VisitForm, string][] = [
  ["stick_number", "Stick number"],
  ["network_type", "Network Type"],
  ["category", "Category"],
  ["subcategory", "Subcategory"],
];

/** Whether the details (stick, network, checks, issue) must be filled: not on an Incomplete entry. */
export const detailsRequired = (outcome: VisitForm["outcome"]) => outcome !== "incomplete";

export function formErrors(form: VisitForm, categories: Category[]): Record<string, string> {
  const errors: Record<string, string> = {};
  const details = detailsRequired(form.outcome);
  for (const [key, label] of details ? [...REQUIRED, ...DETAILS] : REQUIRED) {
    const value = form[key];
    if (typeof value !== "string" || !value.trim()) errors[key] = `${label} is required`;
  }
  if (details) {
    if (form.latest_apk === null) errors.latest_apk = "Latest APK is required";
    if (form.kiosk_mode === null) errors.kiosk_mode = "Set Kiosk Mode is required";
    if (form.dagent_installed === null) errors.dagent_installed = "Dagent installed is required";
  }
  // A category picked on an Incomplete entry still needs its subcategory.
  if (!details && form.category && !form.subcategory) errors.subcategory = "Subcategory is required";
  const category = categories.find((entry) => entry.name === form.category);
  if (form.category && !category) errors.category = "Pick a category from the list";
  if (category && form.subcategory && !category.subcategories.includes(form.subcategory)) errors.subcategory = "Pick a subcategory of this category";
  if (REPLACED_WITH.has(form.subcategory) && !form.replaced_with.trim()) errors.replaced_with = "Enter the new number";
  return errors;
}

export function toInput(form: VisitForm, planId: string): VisitInput {
  return {
    screen_id: form.screen_id,
    visit_date: form.visit_date,
    dd_code: form.dd_code.trim(),
    venue_name: form.venue_name.trim(),
    stick_number: form.stick_number.trim(),
    installer: form.installer.trim(),
    dolphin_manager: form.dolphin_manager.trim(),
    // Left blank (only allowed on an Incomplete entry): null, so it is never read as a "no".
    network_type: form.network_type || null,
    latest_apk: form.latest_apk,
    kiosk_mode: form.kiosk_mode,
    dagent_installed: form.dagent_installed,
    wifi_ssid: form.network_type === "WiFi" ? form.wifi_ssid.trim() : "",
    wifi_password: form.network_type === "WiFi" ? form.wifi_password.trim() : "",
    category: form.category,
    subcategory: form.subcategory,
    replaced_with: REPLACED_WITH.has(form.subcategory) ? form.replaced_with.trim() : "",
    comments: form.comments.trim(),
    route_plan_id: planId,
    outcome: form.outcome,
  };
}

/** Store fields the visit form shows locked, each group behind its own Edit button; saving updates the store. */
export const LOCKED_GROUPS = {
  wifi: [
    { key: "store_ssid", label: "WiFi name (SSID)" },
    { key: "store_ssid_password", label: "WiFi password", secret: true },
  ],
  owner: [
    { key: "owner_name", label: "Owner's Name" },
    { key: "owner_phone", label: "Contact Number" },
    { key: "owner_email", label: "Email Address" },
  ],
  storeContact: [
    { key: "onsite_contact_name", label: "Store Contact Name" },
    { key: "onsite_contact_phone", label: "Store Contact Phone" },
  ],
} as const satisfies Record<string, readonly { key: keyof Stop; label: string; secret?: boolean }[]>;

export type LockedKey = (typeof LOCKED_GROUPS)[keyof typeof LOCKED_GROUPS][number]["key"];
export type LockedValues = Partial<Record<LockedKey, string>>;

export function lockedValues(stop: Stop, keys: readonly LockedKey[]): LockedValues {
  return Object.fromEntries(keys.map((key) => [key, stop[key] ?? ""]));
}

/** Only the fields that changed, trimmed (the store PATCH merges the rest). */
export function lockedPatch(stop: Stop, form: LockedValues): LockedValues {
  return Object.fromEntries(
    (Object.entries(form) as [LockedKey, string][])
      .filter(([key, value]) => value.trim() !== (stop[key] ?? ""))
      .map(([key, value]) => [key, value.trim()]),
  );
}

/** "Visited" since the store's latest plan: every stick has a visit logged at or after `last_planned_at`. */
export function visitState(stop: Pick<Stop, "screens" | "screen_visits" | "last_planned_at">): "none" | "partly" | "visited" {
  const ids = stop.screens.map((screen) => screen.id);
  const since = stop.last_planned_at ?? "";
  const counted = ids.filter((id) => (stop.screen_visits[id] ?? "") !== "" && (stop.screen_visits[id] ?? "") >= since).length;
  if (!ids.length || counted === 0) return "none";
  return counted === ids.length ? "visited" : "partly";
}

/** What each screen was left as in a plan: its latest log entry there that says Done or Incomplete (`visits`
 *  newest first). A screen with no such entry is not in the map. */
export function screenOutcomes(visits: Pick<Visit, "screen_id" | "route_plan_id" | "outcome">[], planId: string): Map<string, "done" | "incomplete"> {
  const latest = new Map<string, "done" | "incomplete">();
  for (const visit of visits) {
    if (visit.route_plan_id === planId && visit.outcome && !latest.has(visit.screen_id)) latest.set(visit.screen_id, visit.outcome);
  }
  return latest;
}

/** Off a plan (the Log Visit page, the store window): what each screen was left as on `date`, from its latest
 *  log entry dated that day that says Done or Incomplete (`visits` newest first). */
export function screenOutcomesOn(visits: Pick<Visit, "screen_id" | "visit_date" | "outcome">[], date: string): Map<string, "done" | "incomplete"> {
  const latest = new Map<string, "done" | "incomplete">();
  for (const visit of visits) {
    if (visit.visit_date === date && visit.outcome && !latest.has(visit.screen_id)) latest.set(visit.screen_id, visit.outcome);
  }
  return latest;
}

/** Whether this person may change the store's screen details (screens, their pictures, WiFi, the store comment)
 *  here. Mirrors the backend's `store_edit_problem` (domain/auth.py, applied by api/routers/stores.py `_may_edit`):
 *  someone who edits projects always may; someone who only logs visits, only while the store is on a route. A log
 *  entry itself needs `visits.log` alone. */
export function canEditStoreDetails(permissions: readonly string[], stop: Pick<Stop, "route_plan_id">): boolean {
  if (permissions.includes("projects.edit")) return true;
  return permissions.includes("visits.log") && Boolean(stop.route_plan_id);
}
