import { useStoreStatusHistory } from "@/features/visits/api";
import type { StatusChangeView } from "@/lib/api/types";
import { storeGroupChip, storeGroupLabel } from "@/lib/status";
import { cn } from "@/lib/utils";

/** Why a store's status changed, as the history reads it. */
export const CAUSE_LABEL: Record<StatusChangeView["cause"], string> = {
  manual: "Set by hand",
  visit_incomplete: "Screen logged Incomplete",
  route_added: "Added to a route",
  route_removed: "Taken off a route",
  route_closed: "Route closed",
  screens: "Screen status changed",
  device_sync: "CMS data",
  import: "Sheet import",
  backfill: "On a route when the history started",
};

/** "2026-12-15T18:22:10…" → "2026-12-15 18:22", in the viewer's time. */
export function when(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString();
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`;
}

export function StatusPill({ status }: { status: StatusChangeView["to_status"] | null | undefined }) {
  if (!status) return <span className="text-slate-400">new</span>;
  return <span className={cn("rounded border px-1.5 py-px text-[11px] font-medium", storeGroupChip(status))}>{storeGroupLabel(status)}</span>;
}

/** One store's status changes, newest first: from → to, why, who, and the route plan it was on then. */
export function StoreStatusHistory({ projectId, uid }: { projectId: string; uid: string }) {
  const history = useStoreStatusHistory(projectId, uid);
  const items = history.data?.items ?? [];
  return (
    <section aria-label="Status history" className="space-y-2">
      {history.isPending ? (
        <p className="text-xs text-slate-500">Loading…</p>
      ) : history.isError ? (
        <p className="text-xs text-rose-700">Could not load the status history.</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-500">No status changes recorded yet.</p>
      ) : (
        <ol className="space-y-1.5">
          {items.map((change) => (
            <li key={change.id} className="rounded-lg border border-slate-200 p-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill status={change.from_status} />
                <span aria-hidden className="text-slate-400">→</span>
                <StatusPill status={change.to_status} />
                <span className="ml-auto font-mono text-[10px] text-slate-500">{when(change.at)}</span>
              </div>
              <div className="mt-1 text-slate-600">
                {CAUSE_LABEL[change.cause]}
                {change.by ? ` · ${change.by}` : ""}
                {change.route_plan_id ? ` · route: ${change.route_plan_name || "a deleted plan"}` : ""}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
