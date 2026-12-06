"""Shopping lists rely on the session alone, so they keep working without MySQL."""

import json
from collections.abc import Generator
from typing import Any, cast

import redis
from flask import Blueprint, Response, request

from rezeptbuch import auth, validation
from rezeptbuch.config import MAX_SHOPPING_LIST_ITEMS, SSE_KEEPALIVE_SECONDS
from rezeptbuch.errors import message
from rezeptbuch.log import getLogger
from rezeptbuch.payloads import ShoppingListItems, ShoppingListRef
from rezeptbuch.responses import empty, respond
from rezeptbuch.stores import shoppingLists, stats

logger = getLogger("recipes.shoppingLists")

bp = Blueprint("shoppingLists", __name__)


@bp.get("/shoppingLists")
def listRefs() -> Response:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    return respond(shoppingLists.refs(user))


@bp.route("/shoppingLists", methods=["POST", "DELETE"])
def changeRefs() -> Response:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    ref = validation.body(ShoppingListRef)
    if request.method == "POST":
        shoppingLists.addRef(user, ref)
    else:
        shoppingLists.removeRef(user, ref)
    return empty()


def stream(key: str) -> Generator[str]:
    # pubsub holds a pool connection for the SSE lifetime; finally returns it
    # on client disconnect (GeneratorExit) or error, so the pool never leaks.
    pubsub = shoppingLists.subscribe()
    try:
        yield "data: %s\n\n" % json.dumps(shoppingLists.items(key))
        pubsub.subscribe(key)
        while True:
            # not listen(): a generator parked there keeps its connection until a
            # yield, potentially forever
            event = cast(
                dict[str, Any] | None,
                pubsub.get_message(timeout=SSE_KEEPALIVE_SECONDS),
            )
            if event is None:
                yield ": keepalive\n\n"
                continue
            if event["type"] == "message":
                yield "data: %s\n\n" % json.loads(event["data"])["data"]
    except redis.RedisError:
        # stream end triggers the browser EventSource to reconnect
        logger.exception("shopping list stream failed for %s", key)
    finally:
        try:
            pubsub.close()
        except redis.RedisError:
            pass


def handle(key: str) -> Response:
    if request.method == "GET":
        response = Response(stream(key), mimetype="text/event-stream")
        response.headers["X-Accel-Buffering"] = "No"
        response.headers["Cache-Control"] = "no-transform"  # for npm dev
        return response
    items = validation.body(ShoppingListItems).root
    if request.method == "DELETE":
        shoppingLists.deleteItems(key, [item.id for item in items])
    else:
        existing = shoppingLists.itemIds(key)
        added = {item.id for item in items} - existing
        if len(existing) + len(added) > MAX_SHOPPING_LIST_ITEMS:
            return message(413, "Shopping list is full")
        shoppingLists.setItems(key, items)
    stats.touchList(key)
    shoppingLists.publish(key)
    return empty()


METHODS = ["GET", "POST", "PUT", "DELETE"]


@bp.route("/shoppingList", methods=METHODS)
def privateList() -> Response:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    return handle(user)


@bp.route("/shoppingLists/<string:listId>", methods=METHODS)
def publicList(listId: str) -> Response:
    """The own private list (bare username) is owner-only; shared lists are
    public-by-link under "shared:", so they can't address other keys."""
    if listId == auth.sessionGet("userName"):
        return handle(listId)
    if shoppingLists.isSharedId(listId):
        return handle(f"shared:{listId}")
    return auth.unauthorized()
