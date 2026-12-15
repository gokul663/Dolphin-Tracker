import type { PoolFilters, StoreFilters } from "@/lib/api/resources";
import type { Bounds } from "@/components/map/pins";

/** Which page of the store list: rows from `offset`, `limit` of them, only inside `bounds` when set. */
export interface StorePageParams {
  offset: number;
  limit: number;
  bounds: Bounds | null;
}

/** TanStack Query keys. Prefix-based so `invalidateQueries({ queryKey: keys.project(id) })` clears its children. */
export const keys = {
  health: ["health"] as const,
  me: ["me"] as const,
  myRoute: ["my", "route"] as const,
  mapsConfig: ["config", "maps"] as const,
  storeFields: ["config", "store-fields"] as const,
  projects: ["projects"] as const,
  projectList: (limit: number) => ["projects", "list", limit] as const,
  project: (id: string) => ["projects", id] as const,
  projectUploads: (id: string) => ["projects", id, "uploads"] as const,
  routes: (id: string) => ["projects", id, "routes"] as const,
  stores: (id: string) => ["projects", id, "stores"] as const,
  storeList: (id: string, filters: StoreFilters, page: StorePageParams = { offset: 0, limit: 20, bounds: null }) =>
    ["projects", id, "stores", "list", filters, page] as const,
  screenList: (id: string, filters: StoreFilters, page: StorePageParams) => ["projects", id, "stores", "screens", filters, page] as const,
  storesOverview: (id: string, filters: StoreFilters, unit: string) => ["projects", id, "stores", "overview", filters, unit] as const,
  pins: (id: string, filters: StoreFilters) => ["projects", id, "stores", "pins", filters] as const,
  storeFacets: (id: string, filters: StoreFilters) => ["projects", id, "stores", "facets", filters] as const,
  byState: (id: string, filters: StoreFilters) => ["projects", id, "stores", "by-state", filters] as const,
  hardware: (id: string, filters: StoreFilters) => ["projects", id, "stores", "hardware", filters] as const,
  store: (id: string, uid: string) => ["projects", id, "stores", "one", uid] as const,
  visits: (id: string, uid: string) => ["projects", id, "stores", "visits", uid] as const,
  storeComments: (id: string, uid: string) => ["projects", id, "stores", "comments", uid] as const,
  storeStatusHistory: (id: string, uid: string) => ["projects", id, "stores", "status-history", uid] as const,
  statusHistory: (start: string, end: string, projectId: string, toStatus: string) =>
    ["status-history", start, end, projectId, toStatus] as const,
  statusSummary: (start: string, end: string, projectId: string) => ["status-history", "summary", start, end, projectId] as const,
  routePlans: ["route-plans"] as const,
  routePlanList: (status: string) => ["route-plans", "list", status] as const,
  routePlan: (id: string) => ["route-plans", id] as const,
  devicePas: ["device-data", "pas"] as const,
  deviceReview: (id: string) => ["projects", id, "device-review"] as const,
  deviceOtherPa: (id: string) => ["projects", id, "device-other-pa"] as const,
  deviceLogs: (id: string, uid: string, code: string) => ["projects", id, "stores", "logs", uid, code] as const,
  storeSearch: ["store-search"] as const,
  visitSearch: (q: string) => ["visit-search", q] as const,
  storeSearchPins: (filters: PoolFilters) => ["store-search", "pins", filters] as const,
  storeSearchFacets: (filters: PoolFilters) => ["store-search", "facets", filters] as const,
  names: (kind: string) => ["lists", kind] as const,
  installers: ["lists", "installers", "entries"] as const,
  installerWork: ["lists", "installers", "work"] as const,
  categories: ["lists", "categories"] as const,
  job: (jobId: string) => ["jobs", jobId] as const,
  jobResult: (jobId: string) => ["jobs", jobId, "result"] as const,
};
