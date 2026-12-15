import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAllProjects } from "@/features/projects/api";
import { CAUSE_LABEL, StatusPill, when } from "@/features/visits/StatusHistory";
import { keys } from "@/lib/api/keys";
import { storeStatusApi } from "@/lib/api/resources";
import { BUCKET_META, BUCKETS, STORE_BUCKETS, storeGroupLabel, type StatusBucket } from "@/lib/status";
import { cn, SURFACE } from "@/lib/utils";

/** The groups a store can move to, in the order the counts read. */
const GROUPS: readonly StatusBucket[] = [...new Set([...STORE_BUCKETS, ...BUCKETS])].filter((bucket) => bucket !== "Not Registered");

function isoDay(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** The day after `day` (the end of a period is left out, so the last day picked is counted whole). */
function nextDay(day: string): string {
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** Store status changes in a period: how many stores went to each status (and how many were on a route then),
 *  and the changes themselves, newest first, with the route plan each store was on. */
export function StatusHistoryPage() {
  const projects = useAllProjects();
  const [from, setFrom] = useState(isoDay(-30));
  const [to, setTo] = useState(isoDay());
  const [projectId, setProjectId] = useState("");
  const [toStatus, setToStatus] = useState<StatusBucket | "">("");
  const valid = Boolean(from && to && from <= to);
  const start = from;
  const end = valid ? nextDay(to) : "";
  const summary = useQuery({
    queryKey: keys.statusSummary(start, end, projectId),
    queryFn: () => storeStatusApi.summary(start, end, projectId),
    enabled: valid,
  });
  const changes = useInfiniteQuery({
    queryKey: keys.statusHistory(start, end, projectId, toStatus),
    queryFn: ({ pageParam }) => storeStatusApi.between({ start, end, projectId, toStatus, limit: 100, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    enabled: valid,
  });
  const rows = changes.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="font-display text-3xl tracking-[2px] text-brand">Status history</h1>
        <p className="text-sm text-slate-600">Every change of a store's status, with when, why, who, and the route plan the store was on then.</p>
      </div>

      <div role="group" aria-label="Period" className={cn(SURFACE, "flex flex-wrap items-end gap-3 p-3")}>
        <label className="space-y-1 text-xs text-slate-600">
          From
          <Input type="date" aria-label="From" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="h-8 w-40" />
        </label>
        <label className="space-y-1 text-xs text-slate-600">
          To (included)
          <Input type="date" aria-label="To" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="h-8 w-40" />
        </label>
        <label className="space-y-1 text-xs text-slate-600">
          Project
          <select aria-label="Project" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="block h-8 rounded-md border px-2 text-sm">
            <option value="">Every project</option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-1.5">
          {[
            ["Last 7 days", -6],
            ["Last 30 days", -29],
          ].map(([label, days]) => (
            <Button key={label} size="sm" variant="outline" onClick={() => { setFrom(isoDay(days as number)); setTo(isoDay()); }}>
              {label}
            </Button>
          ))}
        </div>
        {!valid && <p className="text-xs text-rose-700">Pick a start on or before the end.</p>}
      </div>

      <div role="group" aria-label="Changes by status" className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={toStatus === ""}
          onClick={() => setToStatus("")}
          className={cn("rounded-xl border bg-white px-3 py-2 text-left", toStatus === "" && "ring-2 ring-brand")}
        >
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Every change</div>
          <div className="text-xl font-semibold tabular-nums">{summary.data?.total ?? "…"}</div>
        </button>
        {GROUPS.map((group) => {
          const count = summary.data?.by_status[group] ?? 0;
          const onRoute = summary.data?.on_route[group] ?? 0;
          return (
            <button
              key={group}
              type="button"
              aria-pressed={toStatus === group}
              aria-label={`Changed to ${storeGroupLabel(group)}: ${count}`}
              onClick={() => setToStatus(toStatus === group ? "" : group)}
              className={cn("rounded-xl border bg-white px-3 py-2 text-left", toStatus === group && "ring-2 ring-brand")}
              title={`${BUCKET_META[group].members} · ${onRoute} of them on a route plan at the time`}
            >
              <div className="font-mono text-[10px] uppercase tracking-wider" style={{ color: BUCKET_META[group].color }}>
                To {storeGroupLabel(group)}
              </div>
              <div className="text-xl font-semibold tabular-nums">{summary.isPending ? "…" : count}</div>
              <div className="text-[11px] text-slate-500">{onRoute} on a route</div>
            </button>
          );
        })}
      </div>

      <div className={cn(SURFACE, "overflow-x-auto")}>
        <table className="w-full text-sm" aria-label="Status changes">
          <thead className="bg-slate-50 text-left font-mono text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="p-2">When</th>
              <th className="p-2">Store</th>
              <th className="p-2">Project</th>
              <th className="p-2">Change</th>
              <th className="p-2">Why</th>
              <th className="p-2">Route plan then</th>
              <th className="p-2">By</th>
            </tr>
          </thead>
          <tbody>
            {changes.isPending && valid ? (
              <tr><td colSpan={7} className="p-6 text-center text-slate-500">Loading…</td></tr>
            ) : changes.isError ? (
              <tr><td colSpan={7} className="p-6 text-center text-rose-700">Could not load the changes.</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="p-6 text-center text-slate-500">No status changes in this period.</td></tr>
            ) : (
              rows.map((change) => (
                <tr key={change.id} className="border-t align-top">
                  <td className="whitespace-nowrap p-2 font-mono text-xs">{when(change.at)}</td>
                  <td className="p-2">
                    {change.store_name || change.stop_uid}
                    {change.external_id && <div className="font-mono text-[11px] text-slate-500">{change.external_id}</div>}
                  </td>
                  <td className="p-2 text-xs">{change.project_name || "(deleted project)"}</td>
                  <td className="whitespace-nowrap p-2 text-xs">
                    <StatusPill status={change.from_status} /> <span aria-hidden className="text-slate-400">→</span> <StatusPill status={change.to_status} />
                  </td>
                  <td className="p-2 text-xs">{CAUSE_LABEL[change.cause]}</td>
                  <td className="p-2 text-xs">{change.route_plan_id ? change.route_plan_name || "(deleted plan)" : "—"}</td>
                  <td className="p-2 text-xs">{change.by || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {changes.hasNextPage && (
          <div className="border-t p-2 text-center">
            <Button size="sm" variant="outline" disabled={changes.isFetchingNextPage} onClick={() => void changes.fetchNextPage()}>
              {changes.isFetchingNextPage ? "Loading…" : "Show more"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
