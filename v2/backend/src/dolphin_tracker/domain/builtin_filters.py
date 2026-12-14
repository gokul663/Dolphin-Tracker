"""Filters on the built-in store details (STORE-MODEL §2): which ones a project can switch on in Settings, and each one
read as an extra field of the matching type so the extra-field filters handle both. Pure, no I/O.

Text, phone, email and URL details filter as a plain yes / no (has a value); a yes/no or a site-checklist question by
Yes / No / no value; a count by a comparison; the sign-up date by a day range; outlet status by its options.
"""
from __future__ import annotations

from typing import Any

from dolphin_tracker.domain.models import FieldDef, FieldType, Project, Stop
from dolphin_tracker.domain.validation import FIELDS_BY_NAME, STORE_FIELDS, Kind, StoreField

# Already filters of their own in the filter bar, or found with the search box: not offered again.
ALWAYS_FILTERS = frozenset({"state", "city", "dma", "venue_type", "pa", "install_type"})
SEARCHED = frozenset({"external_id", "store_name", "addr"})
BUILTIN_FILTERABLE: tuple[str, ...] = tuple(
    spec.name for spec in STORE_FIELDS if spec.name not in ALWAYS_FILTERS | SEARCHED
)
YES_NO = ["Yes", "No"]


class BuiltinFieldDef(FieldDef):
    """A built-in store detail dressed as an extra field, for the filters. Its value is the store's attribute."""


def builtin_field_def(spec: StoreField) -> BuiltinFieldDef:
    if spec.name == "source_date":
        type_, options = FieldType.DATE, []
    elif spec.kind == Kind.INT:
        type_, options = FieldType.NUMBER, []
    elif spec.kind in (Kind.BOOL, Kind.TRISTATE):
        type_, options = FieldType.SELECT, list(YES_NO)
    elif spec.kind == Kind.SELECT:
        type_, options = FieldType.SELECT, list(spec.options)
    elif spec.kind == Kind.PHONE:
        type_, options = FieldType.PHONE, []
    elif spec.kind == Kind.EMAIL:
        type_, options = FieldType.EMAIL, []
    else:  # text, multi-line, URL
        type_, options = FieldType.TEXT, []
    return BuiltinFieldDef(key=spec.name, label=spec.label, type=type_, options=options, filterable=True)


def filter_fields(project: Project) -> dict[str, FieldDef]:
    """Every field the project filters on, by key: its extra fields marked Filter, then the built-in details switched
    on in Settings. An extra field that shares a built-in's key (an old project's) wins."""
    fields: dict[str, FieldDef] = {field.key: field for field in project.field_schema if field.filterable}
    keys = {field.key for field in project.field_schema}
    for name in project.builtin_filters:
        if name in BUILTIN_FILTERABLE and name not in keys:
            fields[name] = builtin_field_def(FIELDS_BY_NAME[name])
    return fields


def filter_value(stop: Stop, field: FieldDef) -> Any:
    """The value a filter reads: an extra field's stored value, or the store's built-in detail (a yes/no as "Yes" /
    "No", unknown as None)."""
    if not isinstance(field, BuiltinFieldDef):
        return stop.fields.get(field.key)
    value = getattr(stop, field.key, None)
    if isinstance(value, bool):
        return "Yes" if value else "No"
    return value


def builtin_filters_problems(names: list[str]) -> list[str]:
    return [f"'{name}' cannot be a filter" for name in names if name not in BUILTIN_FILTERABLE]
