"""Route plan preview and creation as worker jobs: a large plan (the optimizer, Google driving times) can take
longer than the API's 29 s. The API starts the job; the worker runs the same RoutePlanService call and stores what
the endpoint would have answered (status code and body), which the client reads when the job is done."""
from __future__ import annotations

import uuid
from typing import Any

from aws_lambda_powertools import Logger
from pydantic import BaseModel

from dolphin_tracker.domain.errors import ConflictError, NotFoundError, ValidationFailed
from dolphin_tracker.domain.models import Job, JobStatus, JobType
from dolphin_tracker.domain.route_plans import RoutePlanCreate
from dolphin_tracker.repositories.files import FileStore, result_key
from dolphin_tracker.repositories.jobs import JobRepository
from dolphin_tracker.repositories.worker_invoker import WorkerInvoker
from dolphin_tracker.services.route_plans import RoutePlanService

logger = Logger(child=True)

PLAN_JOBS = (JobType.PLAN_PREVIEW, JobType.PLAN_CREATE)


class PlanJobView(BaseModel):
    """A plan job as the client polls it. Once `status` is succeeded, `result_status` and `result` are what
    `POST /route-plans/preview` or `POST /route-plans` would have answered (200/201 with the body, or an error)."""

    id: str
    type: JobType
    status: JobStatus
    message: str = ""
    result_status: int | None = None
    result: Any = None


class PlanJobService:
    def __init__(self, jobs: JobRepository, files: FileStore, invoker: WorkerInvoker | None = None) -> None:
        self._jobs = jobs
        self._files = files
        self._invoker = invoker

    def start(self, job_type: JobType, body: RoutePlanCreate, by: str = "") -> PlanJobView:
        assert self._invoker is not None, "PlanJobService.start needs a WorkerInvoker"
        if job_type not in PLAN_JOBS:
            raise ValueError(f"{job_type} is not a plan job")
        job = Job(id=uuid.uuid4().hex, type=job_type, status=JobStatus.RUNNING, message="Working out the days",
                  payload={"body": body.model_dump(mode="json"), "by": by})
        self._jobs.put(job)
        try:
            self._invoker.invoke({"job_id": job.id, "job_type": job_type.value})
        except Exception as exc:
            logger.exception("Could not invoke the worker", extra={"job_id": job.id})
            self._jobs.set_status(job.id, JobStatus.FAILED, message="Could not start the worker")
            raise RuntimeError("Could not start the worker") from exc
        return self._view(job)

    def get(self, job_id: str) -> PlanJobView:
        job = self._jobs.get(job_id)
        if job is None or job.type not in PLAN_JOBS:
            raise NotFoundError(f"Plan job {job_id} not found")
        return self._view(job)

    def _view(self, job: Job) -> PlanJobView:
        view = PlanJobView(id=job.id, type=job.type, status=job.status, message=job.message)
        if job.status == JobStatus.SUCCEEDED and job.result_key:
            outcome = self._files.get_json(job.result_key)
            view.result_status, view.result = outcome["status"], outcome["body"]
        return view

    def run(self, job_id: str, plans: RoutePlanService) -> None:
        """On the worker: run the plan call and keep its answer. A rule the plan breaks (422, 409, 404) is an
        answer too; only a crash fails the job."""
        job = self._jobs.get(job_id)
        if job is None:
            logger.error("Plan job not found", extra={"job_id": job_id})
            return
        body = RoutePlanCreate.model_validate(job.payload["body"])
        try:
            try:
                if job.type == JobType.PLAN_PREVIEW:
                    outcome = {"status": 200, "body": plans.preview(body).model_dump(mode="json")}
                else:
                    outcome = {"status": 201, "body": plans.create(body, by=job.payload.get("by", "")).model_dump(
                        mode="json")}
            except ValidationFailed as exc:
                outcome = {"status": 422, "body": {"detail": exc.detail}}
            except ConflictError as exc:
                outcome = {"status": 409, "body": {"detail": str(exc)}}
            except NotFoundError as exc:
                outcome = {"status": 404, "body": {"detail": str(exc)}}
            key = result_key(job_id)
            self._files.put_json(key, outcome)
            self._jobs.set_result(job_id, key, message="Done")
        except Exception:
            logger.exception("Plan job crashed", extra={"job_id": job_id})
            self._jobs.set_status(job_id, JobStatus.FAILED, message="The plan could not be worked out")
            raise
