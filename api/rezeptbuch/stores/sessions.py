"""Flask-Session's server-side sessions, "session:<id>" in redis db 2."""

from collections.abc import Iterator
from typing import Any, cast

from flask import current_app

from rezeptbuch.stores import clients


def deleteUser(user: str):
    """So a re-registered name can't inherit the sessions."""
    # Flask-Session's interface, untyped
    serializer = cast(Any, current_app.session_interface).serializer
    for key in cast(Iterator[bytes], clients.sessions.scan_iter("session:*")):
        raw = cast(bytes | None, clients.sessions.get(key))
        try:
            data = cast(
                dict[str, Any], serializer.decode(raw) if raw is not None else {}
            )
        except Exception:
            continue
        if data.get("userName") == user:
            clients.sessions.delete(key)
