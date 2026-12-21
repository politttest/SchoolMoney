"""Small helpers shared by views and DTO builders."""
import uuid
from datetime import date, datetime, timezone


def is_uuid(value) -> bool:
    """IDs in the API are UUID strings; anything else can never match a row (-> 404, not 500)."""
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def iso_timestamp(value: datetime | None) -> str | None:
    """Timestamp as JavaScript's toISOString(): UTC, milliseconds, 'Z' suffix."""
    if value is None:
        return None
    return value.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def iso_date(value: date | datetime | None) -> str | None:
    """Calendar date as 'YYYY-MM-DD'."""
    if value is None:
        return None
    if isinstance(value, datetime):
        value = value.astimezone(timezone.utc).date()
    return value.isoformat()


def warsaw_today() -> str:
    """Today's date (YYYY-MM-DD) in Poland (settings.TIME_ZONE = Europe/Warsaw) — mirrors warsawToday() in shared."""
    from django.utils import timezone as dj_timezone

    return dj_timezone.localdate().isoformat()
