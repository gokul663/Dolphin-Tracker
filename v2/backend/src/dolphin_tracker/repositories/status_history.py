"""Store status history items (domain/status_history.py): `PROJECT#<id>` / `STATUSLOG#<uid>#<at>#<id>`, and in
GSI1 under `STATUSLOG` by time, so a period's changes across every project are one range. Only ever added: a store
or project deleted keeps its history."""
from __future__ import annotations

from typing import Any, Protocol

from boto3.dynamodb.conditions import Attr

from dolphin_tracker.domain.cursors import encode_cursor
from dolphin_tracker.domain.models import Page
from dolphin_tracker.domain.status_history import StatusChange
from dolphin_tracker.repositories.dynamo import GSI1_KEY, Keys, from_ddb, query_page, strip_internal, to_ddb


class StatusHistoryRepository(Protocol):
    def add_many(self, changes: list[StatusChange]) -> None: ...
    def list_for_store(
        self, project_id: str, stop_uid: str, *, limit: int = 50, cursor: str | None = None
    ) -> Page[StatusChange]:
        """Newest first."""
        ...
    def list_between(
        self, start: str, end: str, *, project_id: str = "", to_status: str = "", limit: int = 100,
        cursor: str | None = None,
    ) -> Page[StatusChange]:
        """Changes with `start <= at < end` (ISO dates or times), newest first, optionally of one project or to one
        status. With a filter a page may hold fewer than `limit`: follow `next_cursor`."""
        ...


def _item(change: StatusChange) -> dict[str, Any]:
    return {**Keys.status_log(change.project_id, change.stop_uid, change.at, change.id), "entity": "STATUSLOG",
            **to_ddb(change.model_dump(mode="json"))}


class DynamoStatusHistoryRepository:
    def __init__(self, table) -> None:
        self._table = table

    def add_many(self, changes: list[StatusChange]) -> None:
        if not changes:
            return
        with self._table.batch_writer() as batch:
            for change in changes:
                batch.put_item(Item=_item(change))

    def list_for_store(
        self, project_id: str, stop_uid: str, *, limit: int = 50, cursor: str | None = None
    ) -> Page[StatusChange]:
        kwargs: dict[str, Any] = {
            "KeyConditionExpression": "PK = :pk AND begins_with(SK, :prefix)",
            "ExpressionAttributeValues": {":pk": Keys.project(project_id)["PK"],
                                          ":prefix": Keys.status_log_prefix(stop_uid)},
            "ScanIndexForward": False,
            "Limit": limit,
        }
        response = query_page(self._table, kwargs, cursor)
        items = [StatusChange.model_validate(from_ddb(strip_internal(item))) for item in response.get("Items", [])]
        return Page(items=items, next_cursor=encode_cursor(response.get("LastEvaluatedKey")))

    def list_between(
        self, start: str, end: str, *, project_id: str = "", to_status: str = "", limit: int = 100,
        cursor: str | None = None,
    ) -> Page[StatusChange]:
        kwargs: dict[str, Any] = {
            "IndexName": "GSI1",
            "KeyConditionExpression": "GSI1PK = :pk AND GSI1SK BETWEEN :start AND :end",
            # GSI1SK starts with the time, so every record at or after `end` sorts above it (`end` is left out).
            "ExpressionAttributeValues": {":pk": Keys.STATUS_LOG_INDEX, ":start": start, ":end": end},
            "ScanIndexForward": False,
            "Limit": limit,
        }
        condition = None
        if project_id:
            condition = Attr("project_id").eq(project_id)
        if to_status:
            wanted = Attr("to_status").eq(to_status)
            condition = wanted if condition is None else condition & wanted
        if condition is not None:
            kwargs["FilterExpression"] = condition
        response = query_page(self._table, kwargs, cursor, GSI1_KEY)
        items = [StatusChange.model_validate(from_ddb(strip_internal(item))) for item in response.get("Items", [])]
        return Page(items=items, next_cursor=encode_cursor(response.get("LastEvaluatedKey")))


class InMemoryStatusHistoryRepository:
    def __init__(self) -> None:
        self.changes: list[StatusChange] = []

    def add_many(self, changes: list[StatusChange]) -> None:
        self.changes.extend(changes)

    def list_for_store(
        self, project_id: str, stop_uid: str, *, limit: int = 50, cursor: str | None = None
    ) -> Page[StatusChange]:
        found = [c for c in self.changes if c.project_id == project_id and c.stop_uid == stop_uid]
        return _page(sorted(found, key=lambda c: c.at, reverse=True), limit, cursor)

    def list_between(
        self, start: str, end: str, *, project_id: str = "", to_status: str = "", limit: int = 100,
        cursor: str | None = None,
    ) -> Page[StatusChange]:
        found = [c for c in self.changes if start <= c.at < end and (not project_id or c.project_id == project_id)
                 and (not to_status or c.to_status == to_status)]
        return _page(sorted(found, key=lambda c: c.at, reverse=True), limit, cursor)


def _page(items: list[StatusChange], limit: int, cursor: str | None) -> Page[StatusChange]:
    start = int(cursor or 0)
    chunk = items[start:start + limit]
    return Page(items=chunk, next_cursor=str(start + limit) if start + limit < len(items) else None)
