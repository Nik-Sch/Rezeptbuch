"""Redis db 4: anonymous counters per month, and when shopping lists last changed."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import cast

from rezeptbuch.stores import clients

# zset: shopping list redis key -> unix time of its last change
LIST_UPDATED_KEY = "listUpdated"


def _month() -> str:
    return datetime.now(UTC).strftime("%Y-%m")


def countVisit(field: str):
    clients.stats.hincrby(f"stats:{_month()}", field, 1)


def markActive(user: str):
    # HyperLogLog: counts distinct monthly users without storing their names
    clients.stats.pfadd(f"active:{_month()}", user)


def visits() -> dict[str, dict[str, int]]:
    keys = sorted(cast(Iterator[str], clients.stats.scan_iter("stats:*")))
    return {
        key.removeprefix("stats:"): {
            field: int(count)
            for field, count in cast(dict[str, str], clients.stats.hgetall(key)).items()
        }
        for key in keys
    }


def activeUsers() -> dict[str, int]:
    keys = sorted(cast(Iterator[str], clients.stats.scan_iter("active:*")))
    return {key.removeprefix("active:"): clients.stats.pfcount(key) for key in keys}


def touchList(key: str):
    clients.stats.zadd(LIST_UPDATED_KEY, {key: int(datetime.now(UTC).timestamp())})


def listUpdated(key: str) -> int | None:
    updated = clients.stats.zscore(LIST_UPDATED_KEY, key)
    return None if updated is None else int(updated)


def forgetList(key: str):
    clients.stats.zrem(LIST_UPDATED_KEY, key)
