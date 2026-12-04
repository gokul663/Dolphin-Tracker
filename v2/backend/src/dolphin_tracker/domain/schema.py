"""Project field schema: the default entries and validation/coercion of a stop's `fields` map. Pure, no I/O.

Store name and address are fixed core attributes and never appear in a schema.
"""
from __future__ import annotations

import math
import re
from collections.abc import Iterable, Mapping
from datetime import date
from typing import Any

from dolphin_tracker.domain.models import FILTERABLE_TYPES, FieldDef, FieldType
from dolphin_tracker.domain.validation import FIELDS_BY_NAME, normalize_external_id, validate_store_values

PHONE_RE = re.compile(r"[+()\d\s.-]{7,20}")
EMAIL_RE = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
KEY_RE = re.compile(r"[a-z][a-z0-9_]{0,63}")
# Attribute names a schema key may not take: the stop's own attributes, including every first-class store field
# (STORE-MODEL §2), so an extra field can never shadow one.
CORE_KEYS = frozenset(
    {
        "uid", "display_id", "lat", "lng", "geocoded", "installer", "day", "seq", "status", "screens", "comment",
        "review_notes",
        "additional_task", "installer_name", "updated_by", "route_stale", "updated_at", "fields",
        *FIELDS_BY_NAME,
    }
)

# The store model v2 makes the round-1 defaults (PA, DMA, venue type, owner contacts) first-class attributes, so
# a new project starts with no extra fields; unrecognised sheet columns are added by the import (§1.2).
DEFAULT_FIELD_SCHEMA: tuple[FieldDef, ...] = ()


def default_field_schema() -> list[FieldDef]:
    """A fresh copy of the default schema, safe to mutate."""
    return [field.model_copy(deep=True) for field in DEFAULT_FIELD_SCHEMA]


def is_blank(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    return isinstance(value, str) and not value.strip()


def _as_text(value: Any) -> str:
    return "" if is_blank(value) else str(value).strip()


def _parse_number(value: Any) -> float | int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    try:
        number = float(str(value).strip())
    except ValueError:
        return None
    if not math.isfinite(number):
        return None
    return int(number) if number.is_integer() else number


def _type_error(field: FieldDef, value: Any) -> str | None:
    """Message when a non-blank value does not fit the field type, else None."""
    text = _as_text(value)
    match field.type:
        case FieldType.PHONE:
            return None if PHONE_RE.fullmatch(text) else f"{field.label}: enter a valid phone number"
        case FieldType.EMAIL:
            return None if EMAIL_RE.fullmatch(text) else f"{field.label}: enter a valid email"
        case FieldType.NUMBER:
            return None if _parse_number(value) is not None else f"{field.label}: must be a number"
        case FieldType.SELECT:
            return None if text in field.options else f"{field.label}: must be one of {', '.join(field.options)}"
        case FieldType.DATE:
            try:
                date.fromisoformat(text)
            except ValueError:
                return f"{field.label}: use a YYYY-MM-DD date"
            return None
        case _:
            return None


def with_sheet_fields(schema: Iterable[FieldDef], stops: Iterable[Any]) -> list[FieldDef]:
    """`schema` plus a text field for each "Other imported data" key the stops carry that it does not list yet, so a
    sheet's extra columns are kept (and shown, exported) instead of refused. Keys that cannot be a field key (bad
    format, or a core attribute) are left out and still reported by `validate_fields`."""
    fields = list(schema)
    known = {field.key for field in fields}
    for stop in stops:
        for key in stop.fields:
            if key not in known and KEY_RE.fullmatch(key) and key not in CORE_KEYS:
                known.add(key)
                fields.append(FieldDef(key=key, label=key.replace("_", " ").capitalize(), source_column=key))
    return fields


def validate_fields(
    schema: Iterable[FieldDef], fields: Mapping[str, Any], *, partial: bool = False
) -> list[str]:
    """Every problem with `fields` against `schema`, as human-readable messages. Empty list means valid.

    `partial=True` checks only the keys present in `fields` (a PATCH), so a missing required key is not an
    error but an explicitly blanked one is.
    """
    by_key = {field.key: field for field in schema}
    errors = [f"Unknown field '{key}'" for key in fields if key not in by_key]
    for key, field in by_key.items():
        if partial and key not in fields:
            continue
        value = fields.get(key)
        if is_blank(value):
            if field.required:
                errors.append(f"{field.label} is required")
            continue
        message = _type_error(field, value)
        if message:
            errors.append(message)
    return errors


def coerce_fields(schema: Iterable[FieldDef], fields: Mapping[str, Any]) -> dict[str, Any]:
    """Normalise values for storage: strip text, blanks become "", numbers become int/float.

    Keys outside the schema pass through untouched; `validate_fields` is the gate that rejects them.
    """
    by_key = {field.key: field for field in schema}
    coerced: dict[str, Any] = {}
    for key, value in fields.items():
        field = by_key.get(key)
        if field is None:
            coerced[key] = value
        elif is_blank(value):
            coerced[key] = ""
        elif field.type == FieldType.NUMBER:
            number = _parse_number(value)
            coerced[key] = number if number is not None else _as_text(value)
        else:
            coerced[key] = _as_text(value)
    return coerced


def validate_stop_inputs(schema: Iterable[FieldDef], stops: Iterable[Any]) -> list[dict[str, Any]]:
    """Per-row problems for submitted stops (create, append): the store field rules (ExtID, name and address
    required; phone, email, url, select, counts), then the project's schema fields.

    Returns `[{"index": i, "errors": [...]}]` for the bad rows only.
    """
    schema = list(schema)
    bad = []
    for index, stop in enumerate(stops):
        values = {name: getattr(stop, name) for name in FIELDS_BY_NAME}
        values["external_id"] = normalize_external_id(stop.external_id)
        problems = validate_store_values(values)  # ExtID, name, address required; field rules
        for reason in getattr(stop, "needs_attention", []):  # added anyway: that check is skipped
            name = {"store_name": "store_name", "address": "addr", "external_id": "external_id"}.get(str(reason))
            if name and not str(values.get(name) or "").strip():
                problems.pop(name, None)
        problems = list(problems.values())
        problems.extend(validate_fields(schema, stop.fields))
        if problems:
            bad.append({"index": index, "errors": problems})
    return bad


def validate_schema(schema: Iterable[FieldDef], existing_keys: Iterable[str] = ()) -> list[str]:
    """Problems with a schema definition itself: key format, duplicates, clashes with core attributes.

    `existing_keys` (the project's current schema) are allowed even if now reserved: projects created before the
    store model v2 carry e.g. `dma` as an extra field, and editing their schema must keep working."""
    errors: list[str] = []
    seen: set[str] = set()
    grandfathered = set(existing_keys)
    for field in schema:
        if not KEY_RE.fullmatch(field.key):
            errors.append(f"Field key '{field.key}' must be lowercase letters, digits or _ and start with a letter")
        elif field.key in CORE_KEYS and field.key not in grandfathered:
            errors.append(f"Field key '{field.key}' is reserved")
        if field.key in seen:
            errors.append(f"Duplicate field key '{field.key}'")
        seen.add(field.key)
        if not field.label.strip():
            errors.append(f"Field '{field.key}' needs a label")
        if field.type == FieldType.SELECT and not field.options:
            errors.append(f"Select field '{field.key}' needs at least one option")
        if field.filterable and field.type not in FILTERABLE_TYPES:
            errors.append(f"{field.label or field.key}: only number, date and select fields can be filters")
    return errors
