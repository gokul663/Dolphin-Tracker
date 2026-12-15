"""Store status history: one record per change of a store's status group (`statuses.store_group`). Pure.

Kept to count how many stores reached a status in a period, and to see, store by store, when each change came and
whether the store was on a route plan then (for planning the next trip). Records are only ever added."""
from __future__ import annotations

import uuid
from enum import StrEnum

from pydantic import Field

from dolphin_tracker.domain.base import ApiModel
from dolphin_tracker.domain.models import Stop, now_iso
from dolphin_tracker.domain.statuses import StatusBucket


class StatusCause(StrEnum):
    MANUAL = "manual"              # set (or cleared) by hand in Log Visit
    VISIT_INCOMPLETE = "visit_incomplete"  # a screen was logged Incomplete: Needs More Work until someone clears it
    ROUTE_ADDED = "route_added"    # the store joined a route plan
    ROUTE_REMOVED = "route_removed"  # taken out of its plan for good
    ROUTE_CLOSED = "route_closed"  # its plan was closed
    SCREENS = "screens"            # a screen's status was changed by hand (store page, Log Visit)
    DEVICE_SYNC = "device_sync"    # the CMS device report re-statused a screen
    IMPORT = "import"              # a sheet import or update
    BACKFILL = "backfill"          # recorded when this history started (stores already on a plan)


class StatusChange(ApiModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex)
    project_id: str
    stop_uid: str
    store_name: str = ""
    external_id: str = ""
    from_status: StatusBucket | None = None  # None: the store is new
    to_status: StatusBucket
    cause: StatusCause
    # The route plan the store was on at that moment ("" = none); for route causes, the plan that caused it.
    route_plan_id: str = ""
    by: str = ""
    at: str = Field(default_factory=now_iso)


class StatusChangeView(StatusChange):
    """A record as read, with the names of its project and route plan."""

    project_name: str = ""
    route_plan_name: str = ""


def change_between(
    before: Stop | None, after: Stop, project_id: str, cause: StatusCause, *, by: str = "", at: str = "",
    route_plan_id: str | None = None,
) -> StatusChange | None:
    """The record for `before` → `after`, or None when the store's status group did not change."""
    if before is not None and before.store_status == after.store_status:
        return None
    if route_plan_id is None:
        route_plan_id = after.route_plan_id or (before.route_plan_id if before else "")
    plan = route_plan_id
    return StatusChange(
        project_id=project_id, stop_uid=after.uid, store_name=after.store_name, external_id=after.external_id,
        from_status=before.store_status if before else None, to_status=after.store_status, cause=cause,
        route_plan_id=plan, by=by, at=at or now_iso(),
    )
