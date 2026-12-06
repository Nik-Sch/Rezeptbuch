"""Redis db 2: "lists:<user>" holds the user's list refs; items are hashes under the
bare username (private list) or "shared:<uuid>", each with a pubsub channel.
Shopping lists rely on the session alone, so they keep working without MySQL."""

import json
import re
from collections.abc import Generator
from datetime import UTC, datetime
from typing import Any, cast

import redis
from flask import Blueprint, Response, request
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, clients, validation
from rezeptbuch.config import MAX_SHOPPING_LIST_ITEMS, SSE_KEEPALIVE_SECONDS
from rezeptbuch.errors import message
from rezeptbuch.log import getLogger
from rezeptbuch.payloads import ShoppingListItems, ShoppingListRef
from rezeptbuch.responses import respond

logger = getLogger("recipes.shoppingLists")

bp = Blueprint("shoppingLists", __name__)

# Shared lists use a client-generated UUID, so a shared id can never collide with
# a private list (bare username) or a flask-session key ("session:...").
SHARED_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)
# zset in the stats db: shopping list key -> unix time of its last change
LIST_UPDATED_KEY = "listUpdated"


@bp.get("/shoppingLists")
def listRefs() -> ResponseReturnValue:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    key = f"lists:{user}"
    if clients.shoppingLists.llen(key) == 0:
        clients.shoppingLists.lpush(key, json.dumps({"id": user, "name": "Private"}))
    refs = cast(list[str], clients.shoppingLists.lrange(key, 0, -1))
    return respond([json.loads(ref) for ref in refs])


@bp.route("/shoppingLists", methods=["POST", "DELETE"])
def changeRefs() -> ResponseReturnValue:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    # always dumped the same way, so lrem matches the stored string
    ref = json.dumps(validation.body(ShoppingListRef).model_dump())
    clients.shoppingLists.lrem(f"lists:{user}", 0, ref)
    if request.method == "POST":
        clients.shoppingLists.lpush(f"lists:{user}", ref)
    return ""


def items(key: str) -> list[Any]:
    return [json.loads(x) for x in cast(list[str], clients.shoppingLists.hvals(key))]


def stream(key: str) -> Generator[str]:
    # pubsub holds a pool connection for the SSE lifetime; finally returns it
    # on client disconnect (GeneratorExit) or error, so the pool never leaks.
    pubsub = clients.shoppingLists.pubsub()
    try:
        yield "data: %s\n\n" % json.dumps(items(key))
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


def handle(key: str) -> ResponseReturnValue:
    if request.method == "GET":
        response = Response(stream(key), mimetype="text/event-stream")
        response.headers["X-Accel-Buffering"] = "No"
        response.headers["Cache-Control"] = "no-transform"  # for npm dev
        return response
    changed = validation.body(ShoppingListItems).root
    if request.method == "DELETE":
        for item in changed:
            clients.shoppingLists.hdel(key, item.id)
    else:
        existing = set(cast(list[str], clients.shoppingLists.hkeys(key)))
        added = {item.id for item in changed} - existing
        if len(existing) + len(added) > MAX_SHOPPING_LIST_ITEMS:
            return message(413, "Shopping list is full")
        for item in changed:
            clients.shoppingLists.hset(key, item.id, json.dumps(item.model_dump()))
    clients.stats.zadd(LIST_UPDATED_KEY, {key: int(datetime.now(UTC).timestamp())})
    clients.shoppingLists.publish(key, json.dumps({"data": json.dumps(items(key))}))
    return ""


METHODS = ["GET", "POST", "PUT", "DELETE"]


@bp.route("/shoppingList", methods=METHODS)
def privateList() -> ResponseReturnValue:
    user = auth.sessionGet("userName")
    if user is None:
        return auth.unauthorized()
    return handle(user)


@bp.route("/shoppingLists/<string:listId>", methods=METHODS)
def publicList(listId: str) -> ResponseReturnValue:
    """The own private list (bare username) is owner-only; shared lists are
    public-by-link under "shared:", so they can't address other keys."""
    if listId == auth.sessionGet("userName"):
        return handle(listId)
    if SHARED_ID_RE.fullmatch(listId):
        return handle(f"shared:{listId}")
    return auth.unauthorized()
