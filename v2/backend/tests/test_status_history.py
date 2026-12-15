"""A store's status set by hand, and the status history: recorded on each change, read per store and per period."""
import unittest

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws

from dolphin_tracker.api.app import create_app
from dolphin_tracker.api.deps import (
    get_project_repository,
    get_route_plan_repository,
    get_status_history_repository,
    get_store_repository,
)
from dolphin_tracker.domain.models import Project, ProjectType, Screen, Stop
from dolphin_tracker.domain.status_history import StatusCause, StatusChange
from dolphin_tracker.domain.statuses import StatusBucket
from dolphin_tracker.repositories.dynamo import TABLE_DEFINITION
from dolphin_tracker.repositories.memory import (
    InMemoryProjectRepository,
    InMemoryRoutePlanRepository,
    InMemoryStoreRepository,
)
from dolphin_tracker.repositories.status_history import (
    DynamoStatusHistoryRepository,
    InMemoryStatusHistoryRepository,
)


def store(uid: str, status: str = "Upcoming") -> Stop:
    return Stop(uid=uid, store_name=f"Store {uid}", addr="1 Main St", screens=[Screen(id=f"{uid}-s0", status=status)])


class StatusApiTests(unittest.TestCase):
    def setUp(self):
        self.projects = InMemoryProjectRepository()
        self.projects.put(Project(id="p1", name="Atlanta", project_type=ProjectType.OFFLINE))
        self.stores = InMemoryStoreRepository()
        self.stores.put_many("p1", [store("a"), store("b", "Completed")])
        self.history = InMemoryStatusHistoryRepository()
        app = create_app()
        app.dependency_overrides[get_project_repository] = lambda: self.projects
        app.dependency_overrides[get_store_repository] = lambda: self.stores
        app.dependency_overrides[get_route_plan_repository] = lambda: InMemoryRoutePlanRepository()
        app.dependency_overrides[get_status_history_repository] = lambda: self.history
        self.client = TestClient(app)

    def call(self, method: str, path: str, role: str = "operator", **kwargs):
        return self.client.request(method, f"/api{path}", headers={"X-Dev-Role": role}, **kwargs)

    def test_set_by_hand_recorded_and_read_back(self):
        response = self.call("PUT", "/projects/p1/stores/b/status-override", json={"value": "needs_more_work"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["store_status"], "Needs More Work")
        # Done is not set by hand: a store is done when its screens are.
        self.assertEqual(self.call("PUT", "/projects/p1/stores/b/status-override", json={"value": "done"}).status_code,
                         422)
        cleared = self.call("PUT", "/projects/p1/stores/b/status-override", json={"value": ""}).json()
        self.assertEqual((cleared["status_override"], cleared["store_status"]), ("", "Completed"))
        rows = self.call("GET", "/projects/p1/stores/b/status-history").json()["items"]
        # Needs More Work, then cleared: Completed again, as its screens say.
        self.assertEqual([(r["from_status"], r["to_status"], r["cause"]) for r in rows],
                         [("Needs More Work", "Completed", "manual"), ("Completed", "Needs More Work", "manual")])
        self.assertEqual((rows[0]["project_name"], rows[0]["by"]), ("Atlanta", "Local user"))

    def test_period_list_and_summary(self):
        self.call("PUT", "/projects/p1/stores/a/status-override", json={"value": "needs_more_work"})
        day = self.history.changes[0].at[:10]
        listed = self.call("GET", "/status-history", "admin", params={"start": day, "end": "9999-12-31"}).json()
        self.assertEqual([r["stop_uid"] for r in listed["items"]], ["a"])
        summary = self.call("GET", "/status-history/summary", "admin",
                            params={"start": day, "end": "9999-12-31"}).json()
        self.assertEqual((summary["total"], summary["by_status"]), (1, {"Needs More Work": 1}))
        self.assertEqual(self.call("GET", "/status-history", "admin", params={"start": "2027", "end": "2026"})
                         .status_code, 400)

    def test_who_may(self):
        self.assertEqual(self.call("PUT", "/projects/p1/stores/a/status-override", role="viewer",
                                   json={"value": "done"}).status_code, 403)
        self.assertEqual(self.call("PUT", "/projects/p1/stores/a/status-override", json={"value": "maybe"})
                         .status_code, 422)
        self.assertEqual(self.call("GET", "/projects/p1/stores/a/status-history", role="viewer").status_code, 200)
        # The report across projects is for admins; a store's own history is for everyone who sees the store.
        self.assertEqual(self.call("GET", "/status-history", params={"start": "2026", "end": "2027"}).status_code, 403)
        self.assertEqual(self.call("GET", "/status-history/summary", params={"start": "2026", "end": "2027"})
                         .status_code, 403)


@mock_aws
class DynamoStatusHistoryTests(unittest.TestCase):
    def setUp(self):
        table = boto3.resource("dynamodb", region_name="us-east-1").create_table(
            TableName="dolphin-tracker-test", **TABLE_DEFINITION)
        self.repo = DynamoStatusHistoryRepository(table)

    def test_per_store_and_per_period(self):
        def change(uid: str, at: str, to: StatusBucket, project: str = "p1") -> StatusChange:
            return StatusChange(project_id=project, stop_uid=uid, to_status=to, cause=StatusCause.MANUAL, at=at)
        self.repo.add_many([
            change("a", "2026-12-01T10:00:00+00:00", StatusBucket.IN_PROGRESS),
            change("a", "2026-12-03T10:00:00+00:00", StatusBucket.NEEDS_MORE_WORK),
            change("b", "2026-12-02T10:00:00+00:00", StatusBucket.NEEDS_MORE_WORK, project="p2"),
            change("c", "2026-12-05T00:00:00+00:00", StatusBucket.COMPLETED),
        ])
        self.assertEqual([c.at[:10] for c in self.repo.list_for_store("p1", "a").items], ["2026-12-03", "2026-12-01"])
        period = self.repo.list_between("2026-12-01", "2026-12-05")  # the 5th is left out
        self.assertEqual([c.stop_uid for c in period.items], ["a", "b", "a"])
        self.assertEqual([c.stop_uid for c in self.repo.list_between("2026-12-01", "2026-12-05", project_id="p1",
                                                                     to_status="Needs More Work").items], ["a"])
