"""Records store status changes (domain/status_history.py) for the services that change a store, and reads them
back with project and route plan names. A failed write never fails the change itself: it is logged."""
from __future__ import annotations

from collections.abc import Iterable

from aws_lambda_powertools import Logger

from dolphin_tracker.domain.models import Page, Stop
from dolphin_tracker.domain.status_history import StatusCause, StatusChange, StatusChangeView, change_between
from dolphin_tracker.repositories.status_history import StatusHistoryRepository

logger = Logger(child=True)


class StatusRecorder:
    """What a service holds: `record` the stores it changed. Without a repository (most tests) it records nothing."""

    def __init__(self, history: StatusHistoryRepository | None = None) -> None:
        self._history = history

    @property
    def active(self) -> bool:
        """Whether records are kept (callers skip the reads a record needs when not)."""
        return self._history is not None

    def record(
        self, project_id: str, pairs: Iterable[tuple[Stop | None, Stop]], cause: StatusCause, *, by: str = "",
        route_plan_id: str | None = None,
    ) -> list[StatusChange]:
        """Record each (before, after) whose status group changed. Returns the records."""
        if self._history is None:
            return []
        changes = [change for before, after in pairs
                   if (change := change_between(before, after, project_id, cause, by=by, route_plan_id=route_plan_id))]
        if changes:
            try:
                self._history.add_many(changes)
            except Exception:  # the change is made; losing its record must not undo or fail it
                logger.exception("Store status history not written", extra={"count": len(changes)})
        return changes


NO_RECORDER = StatusRecorder()


class StatusHistoryService:
    """Reading the history, with names: project names from the project list, plan names from the plans."""

    def __init__(self, history: StatusHistoryRepository, project_name, plan_name) -> None:
        self._history = history
        self._project_name = project_name  # project id -> name ("" when gone)
        self._plan_name = plan_name  # plan id -> name ("" when gone)

    def _views(self, page: Page[StatusChange]) -> Page[StatusChangeView]:
        projects: dict[str, str] = {}
        plans: dict[str, str] = {}
        items = []
        for change in page.items:
            if change.project_id not in projects:
                projects[change.project_id] = self._project_name(change.project_id)
            if change.route_plan_id and change.route_plan_id not in plans:
                plans[change.route_plan_id] = self._plan_name(change.route_plan_id)
            items.append(StatusChangeView(**change.model_dump(), project_name=projects[change.project_id],
                                          route_plan_name=plans.get(change.route_plan_id, "")))
        return Page(items=items, next_cursor=page.next_cursor)

    def for_store(self, project_id: str, stop_uid: str, *, limit: int = 50,
                  cursor: str | None = None) -> Page[StatusChangeView]:
        return self._views(self._history.list_for_store(project_id, stop_uid, limit=limit, cursor=cursor))

    def between(self, start: str, end: str, *, project_id: str = "", to_status: str = "", limit: int = 100,
                cursor: str | None = None) -> Page[StatusChangeView]:
        if not start or not end or start >= end:
            raise ValueError("Give a start before the end")
        return self._views(self._history.list_between(start, end, project_id=project_id, to_status=to_status,
                                                      limit=limit, cursor=cursor))
