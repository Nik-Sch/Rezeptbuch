import json
import os
from typing import Any

from flask import Blueprint, Response
from pywebpush import webpush  # pyright: ignore[reportUnknownVariableType]

from rezeptbuch import auth, validation
from rezeptbuch.log import getLogger
from rezeptbuch.payloads import PushSubscription
from rezeptbuch.responses import empty, respond
from rezeptbuch.stores import push

logger = getLogger("recipes.push")

bp = Blueprint("push", __name__)


@bp.get("/webpush_public_key")
def publicKey() -> Response:
    return respond({"public_key": os.environ["PUSH_PUBLIC_KEY"]})


@bp.post("/subscriptions/")
@auth.loginRequired
def subscribe() -> Response:
    sub = validation.body(PushSubscription)
    sessionId = auth.sessionGet("id") or "-1"
    push.subscribe(sessionId, sub, auth.user().user)
    logger.info(f"subscribed, {sessionId=}")
    return empty()


def notifyNewRecipe(
    recipe: dict[str, Any],
    exclude: str | None,
    authorGroup: int,
    groups: dict[str, int],
):
    """Pushes to the author's group, except the author's own session. Runs in a
    thread outside the request, so the db lookups are passed in."""
    logger.info(f"sending notifications, but not to {exclude=}")
    for key, value in push.subscriptions():
        try:
            if (
                key.decode() == exclude
                or groups.get(value.get("userName")) != authorGroup
            ):
                continue
            # re-checked: stored before the endpoint allowlist existed
            sub = PushSubscription.model_validate(value["sub"])
            webpush(
                subscription_info=sub.model_dump(),
                data=json.dumps(recipe),
                vapid_private_key=os.environ["PUSH_PRIVATE_KEY"],
                vapid_claims={"sub": "mailto:mail@niklas-schelten.de"},
            )
            logger.info(f"sent to {key=}")
        except Exception as e:
            logger.info(f"removing {key=} because of {e=}")
            push.remove(key)
