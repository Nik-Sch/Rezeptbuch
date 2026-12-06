"""Redis db 0: session id -> {"sub": PushSubscription, "userName"}."""

import json
from collections.abc import Iterator
from typing import Any, cast

from rezeptbuch.payloads import PushSubscription
from rezeptbuch.stores import clients


def subscribe(sessionId: str, sub: PushSubscription, user: str):
    clients.notifications.set(
        sessionId, json.dumps({"sub": sub.model_dump(), "userName": user})
    )


def subscriptions() -> Iterator[tuple[bytes, Any]]:
    """(key, {"sub", "userName"}) of all subscriptions."""
    for key in cast(Iterator[bytes], clients.notifications.scan_iter()):
        raw = cast(bytes | None, clients.notifications.get(key))
        if raw is not None:  # expired since the scan
            yield key, json.loads(raw)


def remove(key: bytes):
    clients.notifications.delete(key)


def deleteUser(user: str):
    for key, value in subscriptions():
        if value.get("userName") == user:
            remove(key)
