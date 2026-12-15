import type { components } from "@/lib/api/schema";
import type { ScreenStatus } from "@/lib/api/types";

/** One palette for chips, charts and map pins (STORE-MODEL §4.2). Upcoming is yellow (amber read too close to
 *  Offline's light red on the map), Completed green. */
export const STATUS_META: Record<ScreenStatus, { label: string; color: string; chip: string }> = {
  Upcoming: { label: "Upcoming", color: "#eab308", chip: "bg-yellow-50 text-yellow-800 border-yellow-300" },
  "Invitation Email Sent": { label: "Invitation Email Sent", color: "#0284c7", chip: "bg-sky-50 text-sky-700 border-sky-200" },
  Shipped: { label: "Shipped", color: "#4f46e5", chip: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  Delivered: { label: "Delivered", color: "#0d9488", chip: "bg-teal-50 text-teal-700 border-teal-200" },
  "Serviced - Needs More Work": {
    label: "Serviced - Needs More Work",
    color: "#c026d3",
    chip: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  },
  Completed: { label: "Completed", color: "#16a34a", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  Offline: { label: "Offline", color: "#dc2626", chip: "bg-rose-50 text-rose-700 border-rose-200" },
  "Not Registered": { label: "Not Registered", color: "#7c3aed", chip: "bg-violet-50 text-violet-700 border-violet-200" },
  Archived: { label: "Archived", color: "#64748b", chip: "bg-slate-100 text-slate-600 border-slate-200" },
  Cancelled: { label: "Cancelled", color: "#3f3f46", chip: "bg-zinc-100 text-zinc-700 border-zinc-300" },
};

export const INSTALLER_COLORS = ["#034EA1", "#009dda", "#7c3aed", "#dc2626", "#16a34a", "#ea580c", "#ca8a04"];

export const PROJECT_TYPE_LABELS: Record<string, string> = {
  new_installation: "New Installation",
  offline: "Offline",
  new_installation_and_offline: "New Installation + Offline",
};

/** The groups the UI shows (backend `StatusBucket`): KPI bubbles, filter chips, map pins and cluster bubbles.
 *  Stored statuses keep all ten. Needs More Work (someone has to find out what is wrong), Not Registered (the CMS
 *  has the device, it never registered), Cancelled (never registered a screen) and Archived (ran for a while,
 *  then archived) are groups of their own. A store's group is the backend's `store_status`: Needs More Work
 *  before all, In Progress while on a route plan (`statuses.store_group`). */
export type StatusBucket = components["schemas"]["StatusBucket"];
export const BUCKETS: readonly StatusBucket[] = ["Completed", "Upcoming", "Needs More Work", "Offline", "Not Registered", "Cancelled", "Archived"];
/** The order of the map's tags. */
export const MAP_BUCKETS: readonly StatusBucket[] = ["Upcoming", "Needs More Work", "Completed", "Offline", "Archived", "Cancelled", "Not Registered"];

export const BUCKET_OF: Record<ScreenStatus, StatusBucket> = {
  Upcoming: "Upcoming",
  "Invitation Email Sent": "Upcoming",
  Shipped: "Upcoming",
  Delivered: "Upcoming",
  "Serviced - Needs More Work": "Needs More Work",
  Completed: "Completed",
  Offline: "Offline",
  "Not Registered": "Not Registered",
  Archived: "Archived",
  Cancelled: "Cancelled",
};

export const bucketOf = (status: ScreenStatus): StatusBucket => BUCKET_OF[status] ?? "Upcoming";

/** Not Registered is a screen's status. A store is never "not registered": one whose least-progressed screen is
 *  reads In Progress, in the lists, the store filters and the map's Locations count (backend `STORE_BUCKET_OF`). */
export const STORE_BUCKETS: readonly StatusBucket[] = BUCKETS.map((bucket) => (bucket === "Not Registered" ? "In Progress" : bucket));
/** A store's group as the backend works it out (`statuses.store_group`), for showing a change before the server
 *  answers: Needs More Work (by hand or on a screen) first, then Done by hand, then In Progress on a route until
 *  every screen is Completed, else the screens' group. */
export function storeGroup(status: ScreenStatus, routePlanId = "", override = ""): StatusBucket {
  if (override === "needs_more_work" || status === "Serviced - Needs More Work") return "Needs More Work";
  if (override === "done") return "Completed";
  const group = storeBucketOf(status);
  return routePlanId && !["Completed", "Archived", "Cancelled"].includes(group) ? "In Progress" : group;
}

/** How a store's status reads: its screens' status ("Delivered", "Completed") while the store's group is just
 *  theirs, else the store's own group (Needs More Work, In Progress on a route, Done set by hand). */
export function storeStanding(stop: { status: ScreenStatus; store_status: StatusBucket }): { label: string; chip: string; own: boolean } {
  const own = stop.store_status !== storeBucketOf(stop.status);
  return own
    ? { label: storeGroupLabel(stop.store_status), chip: storeGroupChip(stop.store_status), own }
    : { label: storeStatusLabel(stop.status), chip: STATUS_META[stop.status]?.chip ?? storeGroupChip(stop.store_status), own };
}

/** A store's own group as the backend sends it (`store_status`), as a label and a chip. */
export const storeGroupLabel = (group: StatusBucket): string => BUCKET_LABEL[group] ?? group;
export const storeGroupChip = (group: StatusBucket): string => BUCKET_META[group]?.chip ?? BUCKET_META.Upcoming.chip;
export const storeBucketOf = (status: ScreenStatus): StatusBucket => (status === "Not Registered" ? "In Progress" : bucketOf(status));
export const storeStatusLabel = (status: ScreenStatus): string => (status === "Not Registered" ? "In Progress" : STATUS_META[status].label);

/** `color` for pins and dots; `light` → `dark` is the cluster-bubble scale (few → many). */
/** What a group is called on screen. The Completed group reads "Online": its screens are the ones reporting, and
 *  the header's Completed is online + offline together. */
export const BUCKET_LABEL: Record<StatusBucket, string> = {
  Completed: "Online",
  Upcoming: "Upcoming",
  "Needs More Work": "Needs More Work",
  "In Progress": "In Progress",
  Offline: "Offline",
  "Not Registered": "Not Registered",
  Cancelled: "Cancelled",
  Archived: "Archived",
};

export const BUCKET_META: Record<StatusBucket, { color: string; light: string; dark: string; chip: string; members: string }> = {
  Completed: {
    color: "#16a34a", light: "#86efac", dark: "#14532d",
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200", members: "Completed",
  },
  Upcoming: {
    color: "#eab308", light: "#fef08a", dark: "#a16207",
    chip: "bg-yellow-50 text-yellow-800 border-yellow-300",
    members: "Upcoming, Invitation Email Sent, Shipped, Delivered",
  },
  // Visited but not finished: someone has to find out what is wrong. Comes before every other status.
  "Needs More Work": {
    color: "#c026d3", light: "#f0abfc", dark: "#701a75",
    chip: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
    members: "Needs More Work: set by hand, left Incomplete when a route closed, or a screen Serviced - Needs More Work",
  },
  // Stores only, in Not Registered's colour: the store's side of the same thing.
  "In Progress": {
    color: "#7c3aed", light: "#c4b5fd", dark: "#4c1d95",
    chip: "bg-violet-50 text-violet-700 border-violet-200",
    members: "In Progress: on an active route plan, or a screen is in the CMS data but has not registered yet",
  },
  Offline: {
    color: "#dc2626", light: "#fca5a5", dark: "#7f1d1d",
    chip: "bg-rose-50 text-rose-700 border-rose-200", members: "Offline",
  },
  "Not Registered": {
    color: "#7c3aed", light: "#c4b5fd", dark: "#4c1d95",
    chip: "bg-violet-50 text-violet-700 border-violet-200", members: "Not Registered: in the CMS data, never registered",
  },
  Cancelled: {
    color: "#3f3f46", light: "#a1a1aa", dark: "#18181b",
    chip: "bg-zinc-100 text-zinc-700 border-zinc-300", members: "Cancelled: never registered a screen",
  },
  Archived: {
    color: "#64748b", light: "#cbd5e1", dark: "#334155",
    chip: "bg-slate-100 text-slate-600 border-slate-200", members: "Archived: ran for a while, then archived",
  },
};

/** The group's colour as text on white (numbers in pins, header bubbles): yellow needs its darker shade to be read. */
export const bucketInk = (bucket: StatusBucket): string => (bucket === "Upcoming" ? "#a16207" : BUCKET_META[bucket].color);

/** How far along the light → dark scale a cluster still takes dark text: further for yellow, which stays pale longer. */
export const darkTextUntil = (bucket: StatusBucket): number => (bucket === "Upcoming" ? 0.7 : 0.35);

/** Cluster counts at which the shade starts (lightest) and saturates (darkest), on a log scale. */
export const SHADE_RANGE = [2, 200] as const;

function mix(from: string, to: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** 0 (few) … 1 (many) on a log scale of `count`. */
export function shadeLevel(count: number): number {
  const [min, max] = SHADE_RANGE;
  return Math.min(1, Math.max(0, Math.log(Math.max(count, min) / min) / Math.log(max / min)));
}

/** A cluster bubble's colour: the group's light shade for a few stores, its dark shade for many. On the dark map
 *  the scale is turned round, since dark means nothing there: a dark shade of the group's own colour for a few (dark yellow, dark red), the group's bright colour for
 *  many, so the busy places are the ones that glow. */
export function bucketShade(bucket: StatusBucket, count: number, onDark = false): string {
  const meta = BUCKET_META[bucket];
  return onDark ? mix(bucketDim(bucket), bucketBright(bucket), shadeLevel(count)) : mix(meta.light, meta.dark, shadeLevel(count));
}

/** What the dark map's few end is mixed from: a dark grey that still stands off the map… */
const DARK_MAP_GREY = "#4b5563";
/** …and how much of the group's colour goes into it: enough to tell a dark yellow from a dark red. */
const DIM_TINT = 0.45;

/** The few end of the dark map's scale: the group's bright colour dimmed towards dark grey. */
export function bucketDim(bucket: StatusBucket): string {
  return mix(DARK_MAP_GREY, bucketBright(bucket), DIM_TINT);
}

/** The many end of the dark map's scale: the group's colour, or its light shade where the colour itself is too
 *  dark or too grey to glow on a dark map (Cancelled, Archived, the violet). Red, green and yellow stay themselves. */
export function bucketBright(bucket: StatusBucket): string {
  const meta = BUCKET_META[bucket];
  return bucket === "Archived" || luminance(meta.color) < 0.15 ? meta.light : meta.color;
}

/** Relative luminance (WCAG), 0 black … 1 white. */
function luminance(hex: string): number {
  const [r, g, b] = [0, 1, 2].map((i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const INSTALL_TYPES = ["Technician", "Self install", "Rep install"] as const;
