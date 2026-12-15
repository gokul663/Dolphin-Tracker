"""A store's status set by hand, and the store status history (domain/status_history.py)."""
from __future__ import annotations

from collections import Counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ConfigDict

from dolphin_tracker.api.auth import PrincipalDep
from dolphin_tracker.api.deps import get_status_history_service, get_store_service
from dolphin_tracker.domain.base import ApiModel
from dolphin_tracker.domain.models import Page, Stop
from dolphin_tracker.domain.status_history import StatusChangeView
from dolphin_tracker.domain.statuses import StatusBucket, StatusOverride
from dolphin_tracker.services.status_history import StatusHistoryService
from dolphin_tracker.services.stores import StoreService

router = APIRouter(tags=["status history"])
HistoryDep = Annotated[StatusHistoryService, Depends(get_status_history_service)]
StoresDep = Annotated[StoreService, Depends(get_store_service)]
MAX_SUMMARY_RECORDS = 20000


class StatusOverrideSet(ApiModel):
    """Needs More Work or Done over what the screens and the route say; "" clears it."""

    model_config = ConfigDict(extra="forbid")

    value: StatusOverride


class StatusSummary(ApiModel):
    """How many changes went to each status in the period, and how many of those stores were on a route plan."""

    start: str
    end: str
    total: int
    by_status: dict[str, int]
    on_route: dict[str, int]


@router.put("/projects/{project_id}/stores/{stop_uid}/status-override", response_model=Stop)
def set_status_override(
    project_id: str, stop_uid: str, body: StatusOverrideSet, service: StoresDep, who: PrincipalDep
) -> Stop:
    """Set the store's status by hand (anyone who logs visits, on a route or not); recorded in its history."""
    return service.set_status_override(project_id, stop_uid, body.value, by=who.label)


@router.get("/projects/{project_id}/stores/{stop_uid}/status-history", response_model=Page[StatusChangeView])
def store_status_history(
    project_id: str, stop_uid: str, service: HistoryDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50, cursor: str | None = None,
) -> Page[StatusChangeView]:
    """One store's status changes, newest first, each with the route plan the store was on then."""
    try:
        return service.for_store(project_id, stop_uid, limit=limit, cursor=cursor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/status-history", response_model=Page[StatusChangeView])
def status_history(
    service: HistoryDep,
    start: Annotated[str, Query(description="ISO date or time, included")],
    end: Annotated[str, Query(description="ISO date or time, left out")],
    project_id: str = "",
    to_status: StatusBucket | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    cursor: str | None = None,
) -> Page[StatusChangeView]:
    """Every store status change in a period, newest first; optionally one project's, or to one status."""
    try:
        return service.between(start, end, project_id=project_id, to_status=to_status.value if to_status else "",
                               limit=limit, cursor=cursor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/status-history/summary", response_model=StatusSummary)
def status_summary(
    service: HistoryDep,
    start: Annotated[str, Query(description="ISO date or time, included")],
    end: Annotated[str, Query(description="ISO date or time, left out")],
    project_id: str = "",
) -> StatusSummary:
    """Counts of the period's changes by the status they went to (e.g. how many stores went to Needs More Work)."""
    by_status: Counter[str] = Counter()
    on_route: Counter[str] = Counter()
    cursor: str | None = None
    seen = 0
    try:
        while True:
            page = service.between(start, end, project_id=project_id, limit=500, cursor=cursor)
            for change in page.items:
                by_status[change.to_status.value] += 1
                on_route[change.to_status.value] += int(bool(change.route_plan_id))
            seen += len(page.items)
            if not page.next_cursor or seen >= MAX_SUMMARY_RECORDS:
                break
            cursor = page.next_cursor
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return StatusSummary(start=start, end=end, total=sum(by_status.values()), by_status=dict(by_status),
                         on_route=dict(on_route))
