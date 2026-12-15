"""Go-live step for store statuses (Needs More Work supersedes; In Progress on a route; status history).

    DT_TABLE_NAME=dolphin-tracker-dev python scripts/backfill_store_status.py            # report only
    DT_TABLE_NAME=dolphin-tracker-dev python scripts/backfill_store_status.py --apply    # write

1. Stores with a Needs More Work screen get their stored `status` worked out again: that status now comes before
   every other (`statuses.STATUS_PRECEDENCE`), and projected reads (filters, counts) use the stored value.
2. Each store on an active route plan gets one history record "backfill": from what its screens say to In
   Progress, with its plan, so the history starts with the routes already running.
Safe to repeat: step 1 only writes a status that differs; step 2 skips a store that already has a backfill record.
"""
from __future__ import annotations

import argparse
import sys

from dolphin_tracker.config import get_settings
from dolphin_tracker.domain.models import ScreenStatus, derive_store_status
from dolphin_tracker.domain.status_history import StatusCause, StatusChange
from dolphin_tracker.domain.statuses import store_bucket_of
from dolphin_tracker.domain.venues import VENUES_PROJECT_ID
from dolphin_tracker.repositories.dynamo import get_table
from dolphin_tracker.repositories.projects import DynamoProjectRepository
from dolphin_tracker.repositories.status_history import DynamoStatusHistoryRepository
from dolphin_tracker.repositories.stores import DynamoStoreRepository


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: report only)")
    args = parser.parse_args(argv)
    table = get_table(get_settings())
    projects = DynamoProjectRepository(table)
    stores = DynamoStoreRepository(table)
    history = DynamoStatusHistoryRepository(table)

    project_ids = [VENUES_PROJECT_ID]
    cursor = None
    while True:
        page = projects.list(limit=100, cursor=cursor)
        project_ids += [project.id for project in page.items]
        if not page.next_cursor:
            break
        cursor = page.next_cursor

    restatused = recorded = 0
    for project_id in project_ids:
        stored = {item["uid"]: item.get("status") for item in stores.list_projected(project_id, ("uid", "status"))}
        for stop in stores.list_all(project_id):  # the model works `status` out again on read
            derived = derive_store_status(stop.screens)
            was = stored.get(stop.uid)
            if any(s.status == ScreenStatus.NEEDS_MORE_WORK for s in stop.screens) and was != derived:
                print(f"status  {project_id}/{stop.uid} {stop.store_name!r}: {was} -> {derived}")
                restatused += 1
                if args.apply:
                    stores.update_fields(project_id, stop.uid, {"status": derived.value})
            if stop.route_plan_id and stop.store_status != store_bucket_of(derived):
                done = [c for c in history.list_for_store(project_id, stop.uid, limit=200).items
                        if c.cause == StatusCause.BACKFILL]
                if done:
                    continue
                print(f"history {project_id}/{stop.uid} {stop.store_name!r}: on plan {stop.route_plan_id} "
                      f"-> {stop.store_status}")
                recorded += 1
                if args.apply:
                    history.add_many([StatusChange(
                        project_id=project_id, stop_uid=stop.uid, store_name=stop.store_name,
                        external_id=stop.external_id, from_status=store_bucket_of(derived),
                        to_status=stop.store_status, cause=StatusCause.BACKFILL, route_plan_id=stop.route_plan_id,
                        by="Status history start",
                    )])
    verb = "written" if args.apply else "to write (run with --apply)"
    print(f"{restatused} store statuses and {recorded} history records {verb}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
