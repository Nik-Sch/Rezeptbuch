"""Redis db 0: session id -> {"sub": PushSubscription, "userName"}."""

import json
import os
from collections.abc import Iterator
from typing import Any, cast

from flask import Blueprint
from flask.typing import ResponseReturnValue
from pywebpush import webpush  # pyright: ignore[reportUnknownVariableType]

from rezeptbuch import auth, clients, validation
from rezeptbuch.log import getLogger
from rezeptbuch.payloads import PushSubscription
from rezeptbuch.responses import respond

logger = getLogger("recipes.push")

bp = Blueprint("push", __name__)


@bp.get("/webpush_public_key")
def publicKey() -> ResponseReturnValue:
    return respond({"public_key": os.environ["PUSH_PUBLIC_KEY"]})


@bp.post("/subscriptions/")
@auth.loginRequired
def subscribe() -> ResponseReturnValue:
    sub = validation.body(PushSubscription)
    sessionId = auth.sessionGet("id") or "-1"
    value = {"sub": sub.model_dump(), "userName": auth.user().user}
    clients.notifications.set(sessionId, json.dumps(value))
    logger.info(f"subscribed, {sessionId=}")
    return ""


def subscriptions() -> Iterator[tuple[bytes, Any]]:
    """(key, {"sub", "userName"}) of all subscriptions."""
    for key in cast(Iterator[bytes], clients.notifications.scan_iter()):
        raw = cast(bytes | None, clients.notifications.get(key))
        if raw is not None:  # expired since the scan
            yield key, json.loads(raw)


def notifyNewRecipe(
    recipe: dict[str, Any],
    exclude: str | None,
    authorGroup: int,
    groups: dict[str, int],
):
    """Pushes to the author's group, except the author's own session. Runs in a
    thread outside the request, so the db lookups are passed in."""
    logger.info(f"sending notifications, but not to {exclude=}")
    for key, value in subscriptions():
        if key.decode() != exclude and groups.get(value.get("userName")) == authorGroup:
            _send(key, value, recipe)


def notifyAdmins(payload: dict[str, Any], adminNames: list[str]):
    """Pushes to every session of the admins; like notifyNewRecipe, runs in a thread."""
    for key, value in subscriptions():
        if value.get("userName") in adminNames:
            _send(key, value, payload)


def _send(key: bytes, value: Any, payload: dict[str, Any]):
    """Drops the subscription if the push fails."""
    try:
        # re-checked: stored before the endpoint allowlist existed
        sub = PushSubscription.model_validate(value["sub"])
        webpush(
            subscription_info=sub.model_dump(),
            data=json.dumps(payload),
            vapid_private_key=os.environ["PUSH_PRIVATE_KEY"],
            vapid_claims={"sub": "mailto:mail@niklas-schelten.de"},
        )
        logger.info(f"sent to {key=}")
    except Exception as e:
        logger.info(f"removing {key=} because of {e=}")
        clients.notifications.delete(key)
