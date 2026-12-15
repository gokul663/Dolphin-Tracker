"""Lambda entry point for async jobs, invoked by the API with InvocationType=Event.

Event shape: {"job_id": "...", "job_type": "import_parse" | "routing_build" | "plan_preview" | "plan_create", ...}
Locally (DT_WORKER_MODE=inline) the API calls `dispatch` on a thread with the same event.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from aws_lambda_powertools import Logger

from dolphin_tracker.config import get_settings, resolve_google_server_key
from dolphin_tracker.domain.models import JobType
from dolphin_tracker.repositories.dynamo import get_table
from dolphin_tracker.repositories.files import FileStore, make_file_store
from dolphin_tracker.repositories.jobs import DynamoJobRepository, JobRepository
from dolphin_tracker.repositories.projects import DynamoProjectRepository, ProjectRepository
from dolphin_tracker.repositories.stores import DynamoStoreRepository, StoreRepository
from dolphin_tracker.services.geocoding import GoogleGeocoder
from dolphin_tracker.services.imports import ImportService
from dolphin_tracker.services.routing import RoutingService

logger = Logger()


@dataclass
class WorkerDeps:
    jobs: JobRepository
    projects: ProjectRepository
    stores: StoreRepository
    files: FileStore
    geocoder_factory: Callable[[], Any]  # a fresh geocoder per job; closed when the job ends
    plans_factory: Callable[[], Any] | None = None  # the RoutePlanService for plan jobs (built from AWS when None)


def _plan_service() -> Any:
    """The RoutePlanService the API builds, on the worker: Google driving times and the status history."""
    from dolphin_tracker.repositories.lists import DynamoListRepository
    from dolphin_tracker.repositories.route_plans import DynamoRoutePlanRepository
    from dolphin_tracker.repositories.status_history import DynamoStatusHistoryRepository
    from dolphin_tracker.services.drive_times import GoogleDriveTimes
    from dolphin_tracker.services.lists import ListService
    from dolphin_tracker.services.route_plans import RoutePlanService
    from dolphin_tracker.services.status_history import StatusRecorder

    settings = get_settings()
    table = get_table(settings)
    return RoutePlanService(
        DynamoRoutePlanRepository(table), DynamoStoreRepository(table), DynamoProjectRepository(table),
        ListService(DynamoListRepository(table)), GoogleDriveTimes(resolve_google_server_key(settings)),
        StatusRecorder(DynamoStatusHistoryRepository(table)),
    )


@lru_cache
def default_deps() -> WorkerDeps:
    settings = get_settings()
    table = get_table(settings)
    return WorkerDeps(
        jobs=DynamoJobRepository(table),
        projects=DynamoProjectRepository(table),
        stores=DynamoStoreRepository(table),
        files=make_file_store(settings),
        geocoder_factory=lambda: GoogleGeocoder(resolve_google_server_key(settings)),
    )


def _run_import(event: dict[str, Any], deps: WorkerDeps) -> None:
    geocoder = deps.geocoder_factory()
    try:
        ImportService(deps.jobs, deps.files, geocoder, deps.projects, deps.stores).run(event["job_id"], event)
    finally:
        close = getattr(geocoder, "close", None)
        if close:
            close()


def _run_routing(event: dict[str, Any], deps: WorkerDeps) -> None:
    RoutingService(deps.projects, deps.stores, deps.jobs).run_build(event["job_id"])


def _run_plan(event: dict[str, Any], deps: WorkerDeps) -> None:
    from dolphin_tracker.services.plan_jobs import PlanJobService

    PlanJobService(deps.jobs, deps.files).run(event["job_id"], (deps.plans_factory or _plan_service)())


RUNNERS: dict[JobType, Callable[[dict[str, Any], WorkerDeps], None]] = {
    JobType.IMPORT_PARSE: _run_import,
    JobType.ROUTING_BUILD: _run_routing,
    JobType.PLAN_PREVIEW: _run_plan,
    JobType.PLAN_CREATE: _run_plan,
}


def refresh_venues() -> dict[str, Any]:
    """The Route Planner's all-venues list, from every PA of the device report (asked for from the planner)."""
    from dolphin_tracker.repositories.device_data import make_device_data
    from dolphin_tracker.services.venues import VenueCatalogService

    result = VenueCatalogService(default_deps().stores, make_device_data(get_settings())).refresh_all().model_dump()
    logger.info("Venue refresh finished", extra=result)
    return {"ok": not result["failed"], **result}


def sync_all_devices() -> dict[str, Any]:
    """The daily schedule (EventBridge, 12:00 UTC): sync every project that has a device PA chosen."""
    from dolphin_tracker.repositories.device_data import make_device_data
    from dolphin_tracker.repositories.device_review import DynamoDeviceReviewRepository
    from dolphin_tracker.repositories.status_history import DynamoStatusHistoryRepository
    from dolphin_tracker.services.device_sync import DeviceSyncService
    from dolphin_tracker.services.status_history import StatusRecorder
    from dolphin_tracker.services.stores import StoreService

    settings = get_settings()
    deps = default_deps()
    table = get_table(settings)
    recorder = StatusRecorder(DynamoStatusHistoryRepository(table))
    service = DeviceSyncService(
        deps.projects, deps.stores, DynamoDeviceReviewRepository(table), make_device_data(settings),
        StoreService(deps.stores, deps.projects, recorder=recorder), recorder=recorder,
    )
    result = service.sync_all()
    logger.info("Device sync finished", extra=result)
    return {"ok": not result["failed"], **result}


def dispatch(event: dict[str, Any], deps: WorkerDeps | None = None) -> dict[str, Any]:
    """Run one job event. Shared by the Lambda handler and the inline (local) invoker."""
    if event.get("task") == "device_sync_all":
        return sync_all_devices()
    if event.get("task") == "venues_refresh":
        return refresh_venues()
    job_id = event.get("job_id", "")
    try:
        job_type = JobType(event["job_type"])
    except (KeyError, ValueError):
        logger.error("Unknown job type", extra={"event": event})
        return {"ok": False, "job_id": job_id, "error": "unknown job_type"}
    try:
        RUNNERS[job_type](event, deps or default_deps())
    except NotImplementedError as exc:
        logger.warning("Job runner not implemented", extra={"job_type": job_type, "detail": str(exc)})
        return {"ok": False, "job_id": job_id, "error": str(exc)}
    return {"ok": True, "job_id": job_id}


@logger.inject_lambda_context(log_event=True)
def handler(event: dict[str, Any], context) -> dict[str, Any]:
    return dispatch(event)
