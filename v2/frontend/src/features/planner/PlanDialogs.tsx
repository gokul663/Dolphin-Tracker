import { useEffect, useState } from "react";
import { MaxHoursField } from "@/features/planner/MaxHoursField";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePlanMutations } from "@/features/planner/api";
import { installerBody, InstallerRows, installerProblems, type InstallerDraft } from "@/features/planner/InstallerRows";
import { isVisited, maxHoursText, nextWorkingDay, parseMaxHours, todayIso } from "@/features/planner/planModel";
import { StartLocationField } from "@/features/planner/StartLocationField";
import { StorePicker } from "@/features/planner/StorePicker";
import { skippedMessage } from "@/features/planner/PlanWizard";
import type { PoolStore, Replan, RoutePlanBundle, StartLocation } from "@/lib/api/types";

interface DialogProps {
  bundle: RoutePlanBundle;
  open: boolean;
  onClose: () => void;
}

const failure = (error: unknown, fallback: string) => toast.error(error instanceof Error ? error.message : fallback);

/** Run the plan from today (it started late, or starts early): the current day moves to today when nothing is
 *  logged on it, else a new day starts today and the logged visits keep their day. */
export function StartTodayDialog({ bundle, open, onClose }: DialogProps) {
  const { plan } = bundle;
  const current = plan.days.at(-1)!;
  const mutations = usePlanMutations(plan.id);
  const [recalculate, setRecalculate] = useState(false);
  useEffect(() => {
    if (open) setRecalculate(false);
  }, [open]);
  const today = todayIso();
  const logged = bundle.stops.some((stop) => stop.day === current.number && (stop.outcome !== "" || stop.visited_screens.length > 0));
  const submit = async () => {
    try {
      await mutations.startToday.mutateAsync({ date: today, recalculate, version: plan.version });
      toast.success(logged ? `Day ${current.number + 1} started today` : `Day ${current.number} moved to ${today}`);
      onClose();
    } catch (error) {
      failure(error, "Could not start the plan today");
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Start today</DialogTitle>
          <DialogDescription>
            {logged
              ? `Day ${current.number} (${current.date}) has visits logged, so it keeps its date. Day ${current.number + 1} starts today, ${today}, with the stores still to visit.`
              : `Day ${current.number} was planned for ${current.date}. It moves to today, ${today}, and the forecast days follow. The stores and their order stay as they are.`}
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={recalculate} onChange={(event) => setRecalculate(event.target.checked)} />
          <span>
            Also recalculate the routes
            <span className="block text-xs text-slate-500">
              Lays the open stores out again from today's starts. Locked days and pinned stores stay. Leave it off to keep any order you arranged by hand.
            </span>
          </span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={mutations.startToday.isPending}>
            {mutations.startToday.isPending && <Loader2 className="animate-spin" />} Start today
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Close today and plan the next day: a new date, and per installer where they start (default: last visited stop). */
export function NextDayDialog({ bundle, open, onClose }: DialogProps) {
  const { plan } = bundle;
  const current = plan.days.at(-1)!;
  const mutations = usePlanMutations(plan.id);
  const [date, setDate] = useState(nextWorkingDay(current.date));
  // Blank: every installer keeps their own limits. A number applies to everyone, for this day only.
  const [perDay, setPerDay] = useState("");
  const [maxHours, setMaxHours] = useState("");
  const [starts, setStarts] = useState<Record<string, StartLocation | null>>({});

  useEffect(() => {
    if (!open) return;
    setDate(nextWorkingDay(current.date));
    setPerDay("");
    setMaxHours("");
    setStarts(Object.fromEntries(plan.installers.map((i) => [i.name, bundle.next_starts[i.name] ?? i.start])));
  }, [open, bundle, current.date, plan.installers]);

  const today = bundle.stops.filter((stop) => stop.day === current.number);
  const missed = today.filter((stop) => !isVisited(stop)).length;
  const openCount = bundle.stops.filter((stop) => !isVisited(stop)).length;
  const ready = date > current.date && plan.installers.every((i) => starts[i.name]) && (perDay === "" || (Number(perDay) >= 1 && Number(perDay) <= 50)) && parseMaxHours(maxHours) !== null;

  const submit = async () => {
    try {
      await mutations.nextDay.mutateAsync({
        date,
        stops_per_day: perDay === "" ? null : Number(perDay),
        max_day_hours: maxHours.trim() === "" ? null : parseMaxHours(maxHours),
        starts: Object.fromEntries(Object.entries(starts).filter((entry): entry is [string, StartLocation] => entry[1] !== null)),
        version: plan.version,
      });
      toast.success(`Day ${current.number + 1} planned for ${date}`);
      onClose();
    } catch (error) {
      failure(error, "Could not plan the next day");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Plan day {current.number + 1}</DialogTitle>
          <DialogDescription>
            Each installer keeps their own stops per day and max driving (Edit plan) unless you type a number below: that
            applies to everyone, for this day only. Day {current.number} ({current.date}) closes. {missed} of its {today.length} stops were not visited and go back into the pool;
            all {openCount} open stops are recalculated from the starts below.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="next-date">Date</Label>
            <Input id="next-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            {date <= current.date && <p className="text-xs text-rose-700">Pick a date after {current.date}.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="next-per-day">Stops per day (this day)</Label>
            <Input id="next-per-day" type="number" min={1} max={50} placeholder="Each installer's own" value={perDay} onChange={(e) => setPerDay(e.target.value)} />
          </div>
          <MaxHoursField id="next-max-hours" label="Max driving (this day, hours)" value={maxHours} onChange={setMaxHours} />
        </div>
        <div className="space-y-3">
          <p className="text-xs text-slate-500">Each installer starts where they finished today unless you type a new location.</p>
          {plan.installers.map((installer) => (
            <div key={installer.name} className="space-y-1">
              <Label>{installer.name}</Label>
              <StartLocationField
                label={`Next start for ${installer.name}`}
                value={starts[installer.name] ?? null}
                onChange={(value) => setStarts((current) => ({ ...current, [installer.name]: value }))}
              />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!ready || mutations.nextDay.isPending}>
            {mutations.nextDay.isPending && <Loader2 className="animate-spin" />} Recalculate and plan day {current.number + 1}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const REPLAN_LABELS: Record<Replan, string> = {
  forecast: "Recalculate the coming days (today stays as it is)",
  today: "Recalculate today too",
  none: "Do not recalculate",
};

function ReplanSelect({ value, onChange, allowNone = true }: { value: Replan; onChange: (value: Replan) => void; allowNone?: boolean }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as Replan)}>
      <SelectTrigger aria-label="Recalculate" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(Object.keys(REPLAN_LABELS) as Replan[])
          .filter((key) => allowNone || key !== "none")
          .map((key) => (
            <SelectItem key={key} value={key}>
              {REPLAN_LABELS[key]}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

/** Rename, change the cap, add or remove installers and their starts. */
export function EditPlanDialog({ bundle, open, onClose }: DialogProps) {
  const { plan } = bundle;
  const mutations = usePlanMutations(plan.id);
  const [name, setName] = useState(plan.name);
  const [rows, setRows] = useState<InstallerDraft[]>([]);
  const [replan, setReplan] = useState<Replan>("forecast");

  useEffect(() => {
    if (!open) return;
    setName(plan.name);
    // An installer without limits of their own shows the plan's; saving then makes those their own.
    setRows(plan.installers.map((i) => ({ name: i.name, start: i.start, perDay: i.stops_per_day ?? plan.stops_per_day, maxHours: maxHoursText(i.max_day_hours ?? plan.max_day_hours), startDate: i.start_date ?? plan.days[0]!.date })));
    setReplan("forecast");
  }, [open, plan]);

  const problems = installerProblems(rows);
  const submit = async () => {
    try {
      await mutations.update.mutateAsync({
        name: name.trim(),
        installers: rows.map(installerBody),
        replan,
        version: plan.version,
      });
      toast.success("Plan updated");
      onClose();
    } catch (error) {
      failure(error, "Could not update the plan");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] w-[90vw] max-w-[90vw] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Edit plan</DialogTitle>
          <DialogDescription>Each installer has their own start location and date, stops per day and max driving. Removing an installer who still has stops today needs "Recalculate today too".</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div className="max-h-[55vh] overflow-y-auto">
          {open && <InstallerRows rows={rows} onChange={setRows} />}
        </div>
        <ReplanSelect value={replan} onChange={setReplan} />
        {problems.length > 0 && <p className="text-xs text-amber-700">{problems[0]}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={problems.length > 0 || !name.trim() || mutations.update.isPending}>
            {mutations.update.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pick more stores (any project) and fold them into the plan. */
export function AddStoresDialog({ bundle, open, onClose }: DialogProps) {
  const mutations = usePlanMutations(bundle.plan.id);
  const [selected, setSelected] = useState<Map<string, PoolStore>>(new Map());
  const [replan, setReplan] = useState<Replan>("forecast");

  useEffect(() => {
    if (open) setSelected(new Map());
  }, [open]);

  const submit = async () => {
    try {
      const result = await mutations.addStores.mutateAsync({
        stores: [...selected.values()].map((store) => ({ project_id: store.project_id, stop_uid: store.uid })),
        replan,
        version: bundle.plan.version,
      });
      const note = skippedMessage(result.skipped);
      toast.success(`Added ${selected.size - result.skipped.length} stores`, note ? { description: note } : undefined);
      onClose();
    } catch (error) {
      failure(error, "Could not add the stores");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {/* Wide: the picker has a filter card, a table and a map side by side. */}
      <DialogContent className="max-h-[92vh] w-[90vw] max-w-[90vw] overflow-y-auto sm:max-w-[90vw]">
        <DialogHeader>
          <DialogTitle>Add stores to {bundle.plan.name}</DialogTitle>
          <DialogDescription>New stores go to the coming days unless you recalculate today too.</DialogDescription>
        </DialogHeader>
        <StorePicker selected={selected} onChange={setSelected} planId={bundle.plan.id} />
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <div className="w-80">
            <ReplanSelect value={replan} onChange={setReplan} allowNone={false} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={selected.size === 0 || mutations.addStores.isPending}>
              {mutations.addStores.isPending && <Loader2 className="animate-spin" />} Add {selected.size} stores
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
