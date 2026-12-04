"""Reading a store's extra-field value as the type its field is set to. Pure, no I/O.

Sheet columns arrive as text and are kept as text: changing a field to number or date in Settings does not rewrite
what is stored, it changes how the value is read for filtering and sorting. A value that cannot be read as that type
is left out of a filter (and sorts with the blanks); Settings counts those so nothing is lost silently.
"""
from __future__ import annotations

import math
import re
from datetime import date, datetime
from typing import Any

# "$1,200.50", "1 200", "35%", "(12)" for -12 as accountants write it.
_NUMBER_NOISE = re.compile(r"[$€£,\s%]")
_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}(?=$|[T ])")
_DATE_FORMATS = (
    "%m/%d/%Y", "%m/%d/%y", "%m-%d-%Y", "%m-%d-%y", "%Y/%m/%d", "%m.%d.%Y",
    "%b %d %Y", "%b %d, %Y", "%B %d %Y", "%B %d, %Y", "%d %b %Y", "%d %B %Y", "%d-%b-%Y", "%d-%b-%y",
)


def read_number(value: Any) -> float | None:
    """The number a value stands for, else None (blank or not a number)."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) else None
    text = _NUMBER_NOISE.sub("", str(value).strip())
    negative = text.startswith("(") and text.endswith(")")
    text = text.strip("()")
    if not text:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    if not math.isfinite(number):
        return None
    return -number if negative else number


def read_date(value: Any) -> str | None:
    """The day a value stands for as YYYY-MM-DD, else None. Takes ISO dates and timestamps, M/D/YYYY, M/D/YY and
    month names ("Mar 14 2025", "14-Mar-2025"); a time after the day is ignored."""
    if isinstance(value, (date, datetime)):
        return (value.date() if isinstance(value, datetime) else value).isoformat()
    if value is None or isinstance(value, (bool, int, float)):
        return None
    text = " ".join(str(value).strip().split())
    if not text:
        return None
    if iso := _ISO_DAY.match(text):  # 2025-03-14, 2025-03-14T09:00:00Z, 2025-03-14 09:00
        try:
            return date.fromisoformat(iso.group(0)).isoformat()
        except ValueError:
            return None
    for candidate in (text, text.split(" ")[0]):
        for pattern in _DATE_FORMATS:
            try:
                return datetime.strptime(candidate, pattern).date().isoformat()
            except ValueError:
                continue
    return None
