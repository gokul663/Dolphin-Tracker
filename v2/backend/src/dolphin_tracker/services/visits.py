"""Servicing visits (ROUTE-PLANNER §3, §5): one per stick, logged by a Dolphin manager. A visit never changes
status. Store, address, PA/FA and contacts are snapshotted from the store at submission."""
from __future__ import annotations

from dolphin_tracker.domain.cms_log import comment_log, visit_log
from dolphin_tracker.domain.errors import NotFoundError, ValidationFailed
from dolphin_tracker.domain.lists import REPLACED_WITH_SUBCATEGORIES, NameListKind
from dolphin_tracker.domain.models import Page, Project, Stop, now_iso
from dolphin_tracker.domain.status_history import StatusCause
from dolphin_tracker.domain.statuses import StatusOverride
from dolphin_tracker.domain.visits import StoreComment, StoreCommentInput, Visit, VisitInput, store_outcome
from dolphin_tracker.repositories.projects import ProjectRepository
from dolphin_tracker.repositories.stores import StoreRepository
from dolphin_tracker.repositories.visits import VisitRepository
from dolphin_tracker.services.cms_logs import CmsLogWriter
from dolphin_tracker.services.lists import ListService
from dolphin_tracker.services.route_plans import RoutePlanService
from dolphin_tracker.services.stores import StoreService


class VisitService:
    def __init__(
        self,
        visits: VisitRepository,
        stores: StoreRepository,
        projects: ProjectRepository,
        lists: ListService,
        plans: RoutePlanService | None = None,
        cms_logs: CmsLogWriter | None = None,
        store_service: StoreService | None = None,
    ) -> None:
        self._store_service = store_service  # a screen logged Incomplete marks the store Needs More Work
        self._cms_logs = cms_logs
        self._visits = visits
        self._stores = stores
        self._projects = projects
        self._lists = lists
        self._plans = plans

    def _load(self, project_id: str, stop_uid: str) -> tuple[Project, Stop]:
        project = self._projects.get(project_id)
        if project is None:
            raise NotFoundError(f"Project {project_id} not found")
        stop = self._stores.get(project_id, stop_uid)
        if stop is None:
            raise NotFoundError(f"Stop {stop_uid} not found")
        return project, stop

    def list(self, project_id: str, stop_uid: str, *, limit: int = 50, cursor: str | None = None) -> Page[Visit]:
        self._load(project_id, stop_uid)
        return self._visits.list_for_store(project_id, stop_uid, limit=limit, cursor=cursor)

    def build(self, project: Project, stop: Stop, body: VisitInput, *, logged_by: str = "") -> Visit:
        """Validate the form against the store and the pick lists and snapshot the store's details."""
        if not any(screen.id == body.screen_id for screen in stop.screens):
            raise ValidationFailed("That stick is not on this store", fields={"screen_id": "Unknown stick"})
        # An incomplete entry may leave the issue blank; a category picked still needs a subcategory of it.
        category, subcategory = (
            self._lists.resolve_category(body.category, body.subcategory)
            if body.category or body.subcategory
            else ("", "")
        )
        if subcategory in REPLACED_WITH_SUBCATEGORIES and not body.replaced_with:
            raise ValidationFailed(
                f'"{subcategory}" needs the new number', fields={"replaced_with": "Required for this subcategory"}
            )
        plan_id = body.route_plan_id or stop.route_plan_id
        plan_day = self._plans.stop_day(plan_id, project.id, stop.uid) if plan_id and self._plans else None
        return Visit(
            **body.model_dump(exclude={"category", "subcategory", "route_plan_id"}),
            category=category,
            subcategory=subcategory,
            route_plan_id=plan_id if plan_day is not None else "",  # only when the store is in that plan
            plan_day=plan_day,
            project_id=project.id,
            stop_uid=stop.uid,
            store_name=stop.store_name,
            addr=", ".join(part for part in (stop.addr, stop.city, stop.state, stop.zip) if part),
            pa=stop.pa or project.pa,
            fa=project.field_agent,
            owner_name=stop.owner_name,
            owner_phone=stop.owner_phone,
            owner_email=stop.owner_email,
            store_contact_name=stop.onsite_contact_name,
            store_contact_phone=stop.onsite_contact_phone,
            logged_by=logged_by,
        )

    # ---- the shared log collection (services/cms_logs.py): every entry is also written there ----------------

    def _to_cms(self, entry: Visit | StoreComment, project: Project, stop: Stop) -> str:
        """Write one entry to the shared log collection; when it was written, or "" (off, or it failed: the entry
        stays as it is in Tracker and is sent again by `_send_waiting`)."""
        if self._cms_logs is None or not self._cms_logs.enabled or entry.cms_logged_at:
            return entry.cms_logged_at
        log = visit_log(entry) if isinstance(entry, Visit) else comment_log(entry, stop, project)
        if not self._cms_logs.write(log):
            return ""
        at = now_iso()
        self._visits.mark_cms_logged(entry, at)
        return at

    def _send_waiting(self, project: Project, stop: Stop, *, skip: str) -> None:
        """Send the store's earlier entries that did not reach the log collection (it was unreachable then)."""
        if self._cms_logs is None or not self._cms_logs.enabled:
            return
        waiting: list[Visit | StoreComment] = [
            *self._visits.list_for_store(project.id, stop.uid, limit=200).items,
            *self._visits.list_store_comments(project.id, stop.uid, limit=200).items,
        ]
        for entry in waiting:
            if not entry.cms_logged_at and entry.id != skip:
                self._to_cms(entry, project, stop)

    def create(self, project_id: str, stop_uid: str, body: VisitInput, *, logged_by: str = "") -> Visit:
        project, stop = self._load(project_id, stop_uid)
        visit = self._visits.add(self.build(project, stop, body, logged_by=logged_by))
        visit = visit.model_copy(update={"cms_logged_at": self._to_cms(visit, project, stop)})
        self._send_waiting(project, stop, skip=visit.id)
        if visit.route_plan_id and self._plans:
            self._plans.record_visit(visit.route_plan_id, project_id, stop_uid, visit.screen_id)
            if visit.outcome:
                # The stop is Done or Incomplete from its screens: every one done, or any left incomplete.
                logged = self._visits.list_for_store(project_id, stop_uid, limit=200).items
                outcome = store_outcome([screen.id for screen in stop.screens], logged, visit.route_plan_id)
                if outcome:
                    self._plans.set_outcome(visit.route_plan_id, project_id, stop_uid, outcome)
        needs_work = stop.status_override == StatusOverride.NEEDS_MORE_WORK
        if visit.outcome == "incomplete" and self._store_service and not needs_work:
            # Someone has to find out what is wrong; an operator clears the mark when it is sorted.
            self._store_service.set_status_override(project_id, stop_uid, StatusOverride.NEEDS_MORE_WORK,
                                                    by=logged_by, cause=StatusCause.VISIT_INCOMPLETE)
        self._lists.remember(NameListKind.INSTALLERS, visit.installer)
        self._lists.remember(NameListKind.MANAGERS, visit.dolphin_manager)
        return visit

    # ---- store comments: store-level log entries, no screen ------------------------------------------------

    def on_route(self, project_id: str, stop_uid: str) -> bool:
        """Whether the store is on a route plan now (someone who only logs visits may comment on it then)."""
        return bool(self._load(project_id, stop_uid)[1].route_plan_id)

    def list_comments(
        self, project_id: str, stop_uid: str, *, limit: int = 50, cursor: str | None = None
    ) -> Page[StoreComment]:
        self._load(project_id, stop_uid)
        return self._visits.list_store_comments(project_id, stop_uid, limit=limit, cursor=cursor)

    def add_comment(
        self, project_id: str, stop_uid: str, body: StoreCommentInput, *, created_by: str = ""
    ) -> StoreComment:
        """Record the comment as a log entry and make it the store's comment. Unlike a visit it marks no screen
        visited and leaves the plan's stop as it is."""
        project, stop = self._load(project_id, stop_uid)
        plan_id = body.route_plan_id or stop.route_plan_id
        plan_day = self._plans.stop_day(plan_id, project.id, stop.uid) if plan_id and self._plans else None
        in_plan = plan_day is not None
        comment = self._visits.add_store_comment(StoreComment(
            **body.model_dump(exclude={"route_plan_id"}),
            route_plan_id=plan_id if in_plan else "",
            plan_name=self._plans.plan_name(plan_id) if in_plan and self._plans else "",
            plan_day=plan_day,
            project_id=project.id,
            stop_uid=stop.uid,
            created_by=created_by,
        ))
        comment = comment.model_copy(update={"cms_logged_at": self._to_cms(comment, project, stop)})
        self._send_waiting(project, stop, skip=comment.id)
        return comment
