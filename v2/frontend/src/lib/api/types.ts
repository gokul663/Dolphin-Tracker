/**
 * API types. Every record shape is an alias of the OpenAPI-generated `schema.d.ts` (`npm run gen:api` or
 * `make gen-api`); nothing here re-declares a server shape by hand.
 */
import type { components } from "@/lib/api/schema";

type Schemas = components["schemas"];

export type HealthResponse = Schemas["HealthResponse"];
export type Project = Schemas["Project"];
export type ProjectSummary = Schemas["ProjectSummary"];
export type ProjectCreate = Schemas["ProjectCreate"];
export type ProjectCreated = Schemas["ProjectCreated"];
export type UploadList = Schemas["UploadList"];
export type ProjectUpdate = Schemas["ProjectUpdate"];
export type Kpi = Schemas["Kpi"];
export type Breakdown = Schemas["Breakdown"];
export type FieldDef = Schemas["FieldDef-Output"];
export type FieldDefInput = Schemas["FieldDef-Input"];
export type FieldType = Schemas["FieldType"];
export type Stop = Schemas["Stop"];
export type StopInput = Schemas["StopInput"];
export type ScreenStatus = Schemas["ScreenStatus"];
/** A store's status is its screens' derived status, so one vocabulary covers both. */
export type StopStatus = ScreenStatus;
export type Screen = Schemas["Screen"];
export type ScreenInput = Schemas["ScreenInput"];
export type ScreensUpdate = Schemas["ScreensUpdate"];
/** The server always sends the pop-up's ExtID and address; pins built in the browser (planner maps, tests) may leave
 *  them out. */
type PinAddress = "display_id" | "addr" | "city" | "state" | "zip";
export type Pin = Omit<Schemas["Pin"], PinAddress> & Partial<Pick<Schemas["Pin"], PinAddress>>;
export type StoreDetailsUpdate = Schemas["StoreDetailsUpdate"];
export type ProgressUpdate = Schemas["ProgressUpdate"];
export type StoreFilterOptions = Schemas["StoreFilterOptions"];
export type FieldCheck = Schemas["FieldCheck"];
export type FilterOption = Schemas["FilterOption"];
export type StateCount = Schemas["StateCount"];
export type HardwareCounts = Schemas["HardwareCounts"];
export type StoreFieldSpec = Schemas["StoreFieldSpec"];
export type SkippedStop = Schemas["SkippedStop"];
export type AppendStops = Schemas["AppendStops"];
export type StoreAdd = Schemas["StoreAdd"];
export type AppendResult = Schemas["AppendResult"];
export type RoutesBundle = Schemas["RoutesBundle"];
export type InstallerStats = Schemas["InstallerStats"];
export type RoutingStatus = Schemas["RoutingStatus"];
export type ReassignResult = Schemas["ReassignResult"];
export type Job = Schemas["Job"];
export type JobView = Schemas["JobView"];
export type JobAccepted = Schemas["JobAccepted"];
export type JobStatus = Schemas["JobStatus"];
export type ImportJobCreate = Schemas["ImportJobCreate"];
export type ImportJobCreated = Schemas["ImportJobCreated"];
export type ImportResult = Schemas["ImportResult"];
export type ImportRow = Schemas["ImportRow"];
export type GeocodeResult = Schemas["GeocodeResult"];
export type PlaceHit = Schemas["PlaceHit-Output"];
export type NameEntry = Schemas["NameEntry"];
export type InstallerSave = Schemas["InstallerSave"];
export type InstallerSaved = Schemas["InstallerSaved"];
export type ScreenSheetResult = Schemas["ScreenSheetResult"];
export type SheetScreenRow = Schemas["SheetScreenRow"];
export type InstallerWork = Schemas["InstallerWork"];
export type InstallerWorkReport = Schemas["InstallerWorkReport"];
export type NameListKind = "installers" | "managers";
export type Category = Schemas["Category-Output"];
export type CategoryInput = Schemas["Category-Input"];
export type NetworkType = Schemas["NetworkType"];
export type Visit = Schemas["Visit"];
export type Me = Schemas["Principal"];
export type MyRoute = Schemas["MyRoute"];
export type MyProfileUpdate = Schemas["MyProfileUpdate"];
export type Permission = Schemas["Permission"];
export type Role = Schemas["Role"];
export type VisitInput = Schemas["VisitInput"];
/** A comment on the store as a whole, kept as a log entry of its own (no screen). */
export type StoreComment = Schemas["StoreComment"];
export type StatusOverride = Schemas["StatusOverride"];
export type StatusChangeView = Schemas["StatusChangeView"];
export type StatusSummary = Schemas["StatusSummary"];
export type StoreCommentInput = Schemas["StoreCommentInput"];
export type StartLocation = Schemas["StartLocation"];
export type PlanInstaller = Schemas["PlanInstaller-Output"];
export type PlanDay = Schemas["PlanDay"];
export type PlanStatus = Schemas["PlanStatus"];
export type RoutePlan = Schemas["RoutePlan"];
export type PlanStop = Schemas["PlanStop"];
export type RoutePlanBundle = Schemas["RoutePlanBundle"];
export type RoutePlanCreate = Schemas["RoutePlanCreate"];
export type RoutePlanUpdate = Schemas["RoutePlanUpdate"];
export type PlanStoresAdd = Schemas["PlanStoresAdd"];
export type NextDay = Schemas["NextDay"];
export type StartToday = Schemas["StartToday"];
export type Replan = Schemas["Replan"];
export type DayLock = Schemas["DayLock"];
export type DayLockSet = Schemas["DayLockSet"];
export type StopMove = Schemas["StopMove"];
export type StopMark = Schemas["StopMark"];
export type InsertQuery = Schemas["InsertQuery"];
export type InsertOptions = Schemas["InsertOptions"];
export type InsertOption = Schemas["InsertOption"];
export type DayInsert = Schemas["DayInsert"];
export type PlanResult = Schemas["PlanResult"];
export type PlanPreview = Schemas["PlanPreview"];
export type SkippedStore = Schemas["SkippedStore"];
export type StoreRef = Schemas["StoreRef"];
export type StorePage = Schemas["StorePage"];
export type ScreenPage = Schemas["ScreenPage"];
export type ScreenListRow = Schemas["ScreenListRow"];
export type PoolStore = Schemas["PoolStore"];
export type PoolFacets = Schemas["PoolFacets"];
// Log Visit: a store of any project found by DD code or address.
export type VisitSearchResult = Schemas["VisitSearchResult"];
export type VisitSearchRow = Schemas["VisitSearchRow"];
export type FacetValue = Schemas["FacetValue"];
export type MapsConfig = Schemas["MapsConfig"];
export type DeviceSyncState = Schemas["DeviceSyncState"];
export type StoreDevice = Schemas["StoreDevice"];
export type ScreenDevice = Schemas["ScreenDevice"];
export type ReviewItem = Schemas["ReviewItem"];
export type ReviewPage = Schemas["ReviewPage"];
/** A screen of another PA (or none) at one of the project's addresses: shown for a check, never added. */
export type OtherPaScreen = Schemas["OtherPaScreen"];
export type OtherPaPage = Schemas["OtherPaPage"];
export type DeviceLog = Schemas["DeviceLog"];
export type LogPage = Schemas["LogPage"];
export type SyncResult = Schemas["SyncResult"];
export type StoreOverview = Schemas["StoreOverview"];
export type PopulateResult = Schemas["PopulateResult"];
export type PaList = Schemas["PaList"];
export type OverwriteResult = Schemas["OverwriteResult"];
export type ReviewAdd = Schemas["ReviewAdd"];
export type OverwriteField = Schemas["DeviceOverwrite"]["fields"][number];

/** `Page[T]` from the backend: every list endpoint returns this with an opaque cursor. */
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

/** STORE-MODEL §4.2, in derivation precedence (least progressed first). */
export const STOP_STATUSES: readonly ScreenStatus[] = [
  "Upcoming",
  "Invitation Email Sent",
  "Shipped",
  "Delivered",
  "Serviced - Needs More Work",
  "Not Registered",
  "Offline",
  "Completed",
  "Archived",
  "Cancelled",
];

/** Still needs a technician visit, so it is routed. Offline is not (STORE-MODEL §7 #2). */
export const PENDING_STATUSES: ReadonlySet<ScreenStatus> = new Set([
  "Upcoming",
  "Invitation Email Sent",
  "Shipped",
  "Delivered",
  "Serviced - Needs More Work",
]);

export const isPending = (status: ScreenStatus) => PENDING_STATUSES.has(status);

/** How a store's status derives from its screens (backend `STATUS_PRECEDENCE`): Needs More Work first (it
 *  supersedes every other), then the least progressed. */
const DERIVE_ORDER: readonly ScreenStatus[] = ["Serviced - Needs More Work", ...STOP_STATUSES.filter((status) => status !== "Serviced - Needs More Work")];

/** The store's status from its screens' (`DERIVE_ORDER`). */
export function deriveStatus(statuses: Iterable<ScreenStatus>): ScreenStatus {
  const present = new Set(statuses);
  return DERIVE_ORDER.find((status) => present.has(status)) ?? "Upcoming";
}

/** Body of a 422 raised by a service rule (`ValidationFailed`): message plus optional structured parts. */
export interface ValidationDetail {
  message: string;
  errors?: string[];
  stops?: { index: number; errors: string[] }[];
  /** Detail edits: attribute → message for the store fields that broke a rule. */
  fields?: Record<string, string>;
  suggestions?: string[];
  google_status?: string | null;
  /** Needs review → Add: the address Google was asked about ("" when the report has none). */
  address?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The structured 422 detail, when the server sent one. */
  get validation(): ValidationDetail | null {
    const inner = isRecord(this.detail) ? this.detail.detail : undefined;
    return isRecord(inner) && typeof inner.message === "string" ? (inner as unknown as ValidationDetail) : null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
