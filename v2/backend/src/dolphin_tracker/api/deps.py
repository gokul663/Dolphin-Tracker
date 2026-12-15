"""Dependency wiring. Tests override these with `app.dependency_overrides`."""
from __future__ import annotations

from collections.abc import Callable
from functools import lru_cache
from typing import Annotated

import boto3
from botocore.config import Config
from fastapi import Depends

from dolphin_tracker.config import Settings, get_settings, resolve_google_server_key
from dolphin_tracker.repositories.device_data import DeviceDataSource, make_device_data
from dolphin_tracker.repositories.device_review import DeviceReviewRepository, DynamoDeviceReviewRepository
from dolphin_tracker.repositories.dynamo import dynamodb_resource
from dolphin_tracker.repositories.files import FileStore, make_file_store
from dolphin_tracker.repositories.jobs import DynamoJobRepository, JobRepository
from dolphin_tracker.repositories.lists import DynamoListRepository, ListRepository
from dolphin_tracker.repositories.projects import DynamoProjectRepository, ProjectRepository
from dolphin_tracker.repositories.route_plans import DynamoRoutePlanRepository, RoutePlanRepository
from dolphin_tracker.repositories.status_history import (
    DynamoStatusHistoryRepository,
    InMemoryStatusHistoryRepository,
    StatusHistoryRepository,
)
from dolphin_tracker.repositories.stores import DynamoStoreRepository, StoreRepository
from dolphin_tracker.repositories.visits import DynamoVisitRepository, VisitRepository
from dolphin_tracker.repositories.worker_invoker import WorkerInvoker, make_invoker
from dolphin_tracker.services.cms_logs import CmsLogWriter
from dolphin_tracker.services.device_sync import DeviceSyncService
from dolphin_tracker.services.drive_times import GoogleDriveTimes
from dolphin_tracker.services.geocoding import GoogleGeocoder
from dolphin_tracker.services.imports import ImportService
from dolphin_tracker.services.jobs import JobService
from dolphin_tracker.services.lists import InstallerWorkService, ListService
from dolphin_tracker.services.places import PlacesService
from dolphin_tracker.services.plan_jobs import PlanJobService
from dolphin_tracker.services.projects import ProjectService
from dolphin_tracker.services.route_plans import RoutePlanService
from dolphin_tracker.services.routing import RoutingService
from dolphin_tracker.services.screen_sheet import ScreenSheetService
from dolphin_tracker.services.status_history import StatusHistoryService, StatusRecorder
from dolphin_tracker.services.store_search import StoreSearchService
from dolphin_tracker.services.stores import StoreService
from dolphin_tracker.services.technician import TechnicianService
from dolphin_tracker.services.uploads import UploadService
from dolphin_tracker.services.visit_search import VisitSearchService
from dolphin_tracker.services.visits import VisitService

SettingsDep = Annotated[Settings, Depends(get_settings)]


@lru_cache
def _table(table_name: str, region: str, endpoint: str | None):
    settings = Settings(table_name=table_name, aws_region=region, dynamodb_endpoint_url=endpoint)
    return dynamodb_resource(settings).Table(table_name)


def get_table(settings: SettingsDep):
    return _table(settings.table_name, settings.aws_region, settings.dynamodb_endpoint_url)


def get_project_repository(table: Annotated[object, Depends(get_table)]) -> ProjectRepository:
    return DynamoProjectRepository(table)


def get_store_repository(table: Annotated[object, Depends(get_table)]) -> StoreRepository:
    return DynamoStoreRepository(table)


def get_status_history_repository(
    table: Annotated[object, Depends(get_table)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
) -> StatusHistoryRepository:
    """Kept beside the stores: in the table with them, or in memory when the stores are (tests)."""
    if isinstance(stores, DynamoStoreRepository):
        return DynamoStatusHistoryRepository(table)
    return InMemoryStatusHistoryRepository()


def get_status_recorder(
    history: Annotated[StatusHistoryRepository, Depends(get_status_history_repository)],
) -> StatusRecorder:
    return StatusRecorder(history)


def get_job_repository(table: Annotated[object, Depends(get_table)]) -> JobRepository:
    return DynamoJobRepository(table)


def get_list_repository(table: Annotated[object, Depends(get_table)]) -> ListRepository:
    return DynamoListRepository(table)


def get_list_service(lists: Annotated[ListRepository, Depends(get_list_repository)]) -> ListService:
    return ListService(lists)


def get_file_store(settings: SettingsDep) -> FileStore:
    return make_file_store(settings)


def get_screen_sheet_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    files: Annotated[FileStore, Depends(get_file_store)],
) -> ScreenSheetService:
    return ScreenSheetService(projects, stores, files)


@lru_cache
def _invoker(mode: str, function_name: str, region: str) -> WorkerInvoker:
    return make_invoker(Settings(worker_mode=mode, worker_function_name=function_name, aws_region=region))


def get_worker_invoker(settings: SettingsDep) -> WorkerInvoker:
    return _invoker(settings.worker_mode, settings.worker_function_name, settings.aws_region)


def get_job_service(
    jobs: Annotated[JobRepository, Depends(get_job_repository)],
    files: Annotated[FileStore, Depends(get_file_store)],
    invoker: Annotated[WorkerInvoker, Depends(get_worker_invoker)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    settings: SettingsDep,
) -> JobService:
    def missing_google_key() -> bool:  # §9 #3: outside local, an import without a server key fails fast
        return not settings.is_local and not resolve_google_server_key(settings)

    return JobService(jobs, files, invoker, projects, missing_google_key=missing_google_key)


@lru_cache
def _geocoder(api_key: str) -> GoogleGeocoder:
    return GoogleGeocoder(api_key)  # one httpx.Client per warm process


@lru_cache
def _drive_times(api_key: str) -> GoogleDriveTimes:
    return GoogleDriveTimes(api_key)  # without a key it answers with the straight-line estimate


def get_geocoder(settings: SettingsDep) -> GoogleGeocoder:
    return _geocoder(resolve_google_server_key(settings))


def get_import_service(
    jobs: Annotated[JobRepository, Depends(get_job_repository)],
    files: Annotated[FileStore, Depends(get_file_store)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
) -> ImportService:
    """For synchronous import operations (re-mapping); the geocoding run itself happens on the worker."""
    return ImportService(jobs, files, projects=projects, stores=stores)


def get_routing_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    jobs: Annotated[JobRepository, Depends(get_job_repository)],
    invoker: Annotated[WorkerInvoker, Depends(get_worker_invoker)],
) -> RoutingService:
    return RoutingService(projects, stores, jobs, invoker)


def get_upload_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    jobs: Annotated[JobRepository, Depends(get_job_repository)],
    files: Annotated[FileStore, Depends(get_file_store)],
) -> UploadService:
    return UploadService(projects, jobs, files)


def get_project_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    routing: Annotated[RoutingService, Depends(get_routing_service)],
) -> ProjectService:
    return ProjectService(projects, stores, routing)


def get_store_service(
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    geocoder: Annotated[GoogleGeocoder, Depends(get_geocoder)],
    recorder: Annotated[StatusRecorder, Depends(get_status_recorder)],
) -> StoreService:
    return StoreService(stores, projects, geocoder, recorder)


def get_route_plan_repository(table: Annotated[object, Depends(get_table)]) -> RoutePlanRepository:
    return DynamoRoutePlanRepository(table)


def get_installer_work_service(
    lists: Annotated[ListRepository, Depends(get_list_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    plans: Annotated[RoutePlanRepository, Depends(get_route_plan_repository)],
) -> InstallerWorkService:
    return InstallerWorkService(lists, projects, stores, plans)


def get_route_plan_service(
    plans: Annotated[RoutePlanRepository, Depends(get_route_plan_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    lists: Annotated[ListService, Depends(get_list_service)],
    settings: SettingsDep,
    recorder: Annotated[StatusRecorder, Depends(get_status_recorder)],
) -> RoutePlanService:
    return RoutePlanService(plans, stores, projects, lists, _drive_times(resolve_google_server_key(settings)),
                            recorder)


def get_plan_job_service(
    jobs: Annotated[JobRepository, Depends(get_job_repository)],
    files: Annotated[FileStore, Depends(get_file_store)],
    invoker: Annotated[WorkerInvoker, Depends(get_worker_invoker)],
) -> PlanJobService:
    return PlanJobService(jobs, files, invoker)


def get_technician_service(
    lists: Annotated[ListService, Depends(get_list_service)],
    plans: Annotated[RoutePlanService, Depends(get_route_plan_service)],
    plan_repo: Annotated[RoutePlanRepository, Depends(get_route_plan_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
) -> TechnicianService:
    return TechnicianService(lists, plans, plan_repo, projects, stores)


def get_store_search_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
) -> StoreSearchService:
    return StoreSearchService(projects, stores)


def get_visit_search_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
) -> VisitSearchService:
    return VisitSearchService(projects, stores)


def get_visit_repository(table: Annotated[object, Depends(get_table)]) -> VisitRepository:
    return DynamoVisitRepository(table)


def get_visit_service(
    visits: Annotated[VisitRepository, Depends(get_visit_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    lists: Annotated[ListService, Depends(get_list_service)],
    plans: Annotated[RoutePlanService, Depends(get_route_plan_service)],
    store_service: Annotated[StoreService, Depends(get_store_service)],
    settings: SettingsDep,
) -> VisitService:
    cms_logs = CmsLogWriter(get_device_data(settings), enabled=settings.cms_log_write)
    return VisitService(visits, stores, projects, lists, plans, cms_logs, store_service)


def get_places_service(geocoder: Annotated[GoogleGeocoder, Depends(get_geocoder)]) -> PlacesService:
    return PlacesService(geocoder)


def get_device_review_repository(table: Annotated[object, Depends(get_table)]) -> DeviceReviewRepository:
    return DynamoDeviceReviewRepository(table)


@lru_cache
def _device_data(function_name: str, mongo_uri: str, mongo_uri_param: str, region: str) -> DeviceDataSource | None:
    settings = Settings(
        _env_file=None, device_data_function_name=function_name, mongo_uri=mongo_uri,
        mongo_uri_param=mongo_uri_param, aws_region=region,
    )
    return make_device_data(settings)  # one Mongo client (local) or Lambda client per process


def get_device_data(settings: SettingsDep) -> DeviceDataSource | None:
    return _device_data(
        settings.device_data_function_name, settings.mongo_uri, settings.mongo_uri_param, settings.aws_region
    )


def get_device_sync_service(
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    stores: Annotated[StoreRepository, Depends(get_store_repository)],
    reviews: Annotated[DeviceReviewRepository, Depends(get_device_review_repository)],
    source: Annotated[DeviceDataSource | None, Depends(get_device_data)],
    store_service: Annotated[StoreService, Depends(get_store_service)],
    geocoder: Annotated[GoogleGeocoder, Depends(get_geocoder)],
    recorder: Annotated[StatusRecorder, Depends(get_status_recorder)],
) -> DeviceSyncService:
    return DeviceSyncService(projects, stores, reviews, source, store_service, geocoder, recorder)


def get_status_history_service(
    history: Annotated[StatusHistoryRepository, Depends(get_status_history_repository)],
    projects: Annotated[ProjectRepository, Depends(get_project_repository)],
    plans: Annotated[RoutePlanRepository, Depends(get_route_plan_repository)],
) -> StatusHistoryService:
    def project_name(project_id: str) -> str:
        project = projects.get(project_id)
        return project.name if project else ""

    def plan_name(plan_id: str) -> str:
        plan = plans.get(plan_id)
        return plan.name if plan else ""

    return StatusHistoryService(history, project_name, plan_name)


def get_db_probe(settings: SettingsDep) -> Callable[[], bool]:
    """Fast, non-retrying table check for /health."""

    def probe() -> bool:
        try:
            client = boto3.client(
                "dynamodb",
                region_name=settings.aws_region,
                endpoint_url=settings.dynamodb_endpoint_url or None,
                config=Config(connect_timeout=1, read_timeout=2, retries={"max_attempts": 1}),
            )
            client.describe_table(TableName=settings.table_name)
            return True
        except Exception:
            return False

    return probe
