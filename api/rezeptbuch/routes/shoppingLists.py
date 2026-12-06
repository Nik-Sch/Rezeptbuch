import json
import re
from datetime import UTC, datetime
from typing import Any, cast

import redis
from flask import Blueprint, Response, jsonify, make_response, request

from rezeptbuch import auth
from rezeptbuch.config import (
    MAX_SHOPPING_LIST_ITEM_BYTES,
    MAX_SHOPPING_LIST_ITEMS,
    SSE_KEEPALIVE_SECONDS,
)
from rezeptbuch.log import getLogger
from rezeptbuch.stores import clients

logger = getLogger("recipes.shoppingLists")

bp = Blueprint("shoppingLists", __name__)

# Shared shopping lists are referenced by a client-generated UUID. We match that
# format so a shared id can never collide with a private list (keyed by the bare
# username) or a flask-session key (prefixed "session:") in the same redis db.
SHOPPING_LIST_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)

# zset in the stats redis db: shopping list redis key -> unix time of its last change
LIST_UPDATED_KEY = "listUpdated"


@bp.route("/shoppingLists", methods=["GET", "POST", "DELETE"])
def listOfshoppingLists():
    user_name = auth.sessionGet("userName")
    if user_name is None:
        return auth.unauthorized()

    key = f"lists:{user_name}"
    if request.method == "GET":
        if clients.shoppingLists.llen(key) == 0:
            clients.shoppingLists.lpush(
                key, json.dumps({"id": user_name, "name": "Private"})
            )
        lists = cast(list, clients.shoppingLists.lrange(key, 0, -1))
        decoded = [json.loads(x) for x in lists]
        return jsonify(decoded)
    elif request.method == "POST":
        if request.json is None or "id" not in request.json:
            return make_response(jsonify({"error": "Expected 'id' key"}), 400)
        if "name" not in request.json:
            return make_response(jsonify({"error": "Expected 'name' key"}), 400)
        # make sure the list is unique
        clients.shoppingLists.lrem(key, 0, json.dumps(request.json))
        clients.shoppingLists.lpush(key, json.dumps(request.json))
    else:
        if request.json is None or "id" not in request.json:
            return make_response(jsonify({"error": "Expected 'id' key"}), 400)
        if "name" not in request.json:
            return make_response(jsonify({"error": "Expected 'name' key"}), 400)
        clients.shoppingLists.lrem(key, 0, json.dumps(request.json))
    return make_response("", 200)


def shoppinglist_stream(list_id: str):
    # pubsub holds a pool connection for the SSE lifetime; finally returns it
    # on client disconnect (GeneratorExit) or error, so the pool never leaks.
    pubsub = clients.shoppingLists.pubsub()
    try:
        data = clients.shoppingLists.hvals(list_id)
        data = [json.loads(x) for x in data]  # type: ignore
        yield "data: %s\n\n" % json.dumps(data)
        pubsub.subscribe(list_id)
        while True:
            # avoid listen because a generator parked in listen() keeps
            # a connection until a yield (potentially never).
            message = pubsub.get_message(timeout=SSE_KEEPALIVE_SECONDS)
            if message is None:
                yield ": keepalive\n\n"
                continue
            if message["type"] == "message":
                m = json.loads(message["data"])
                yield "data: %s\n\n" % m["data"]
    except redis.RedisError:
        # stream end triggers the browser EventSource to reconnect
        logger.exception("shopping list stream failed for %s", list_id)
    finally:
        try:
            pubsub.close()
        except redis.RedisError:
            pass


def verifyShoppingListJson(requestJson: Any | None):
    if not isinstance(requestJson, list):
        return make_response(jsonify({"error": "Expected an array"}), 400)
    if len(requestJson) > MAX_SHOPPING_LIST_ITEMS:
        return make_response(jsonify({"error": "Too many elements"}), 413)
    for item in requestJson:
        if not isinstance(item, dict):
            return make_response(
                jsonify({"error": "Each element must be an object"}), 400
            )
        if not isinstance(item.get("id"), str):
            return make_response(jsonify({"error": "Each element requires id"}), 400)
        if len(json.dumps(item)) > MAX_SHOPPING_LIST_ITEM_BYTES:
            return make_response(jsonify({"error": "Element too large"}), 413)
        if "text" not in item:
            return make_response(jsonify({"error": "Each element requires text"}), 400)
        if "checked" not in item:
            return make_response(
                jsonify({"error": "Each element requires checked"}), 400
            )
        if "position" not in item:
            return make_response(
                jsonify({"error": "Each element requires position"}), 400
            )
        if "addedTime" not in item:
            return make_response(
                jsonify({"error": "Each element requires addedTime"}), 400
            )
    return True


def handleShoppingList(list_id: str):
    if request.method == "GET":
        resp = Response(shoppinglist_stream(list_id), mimetype="text/event-stream")
        resp.headers["X-Accel-Buffering"] = "No"
        resp.headers["Cache-Control"] = "no-transform"  # for npm dev
        return resp
    elif request.method == "POST" or request.method == "PUT":
        requestJson: Any = request.json
        verify = verifyShoppingListJson(requestJson)
        if verify is not True:
            return verify
        existing = set(cast(list, clients.shoppingLists.hkeys(list_id)))
        newIds = {item["id"] for item in requestJson} - existing
        if len(existing) + len(newIds) > MAX_SHOPPING_LIST_ITEMS:
            return make_response(jsonify({"error": "Shopping list is full"}), 413)
        for item in requestJson:
            clients.shoppingLists.hset(list_id, item["id"], json.dumps(item))
    elif request.method == "DELETE":
        requestJson: Any = request.json
        verify = verifyShoppingListJson(requestJson)
        if verify is not True:
            return verify
        for item in requestJson:
            clients.shoppingLists.hdel(list_id, item["id"])
    clients.stats.zadd(LIST_UPDATED_KEY, {list_id: int(datetime.now(UTC).timestamp())})
    data = clients.shoppingLists.hvals(list_id)
    data = [json.loads(x) for x in data]  # type: ignore
    toPublish = {}
    toPublish["data"] = json.dumps(data)
    clients.shoppingLists.publish(list_id, json.dumps(toPublish))
    return make_response("", 200)


@bp.route("/shoppingList", methods=["GET", "POST", "PUT", "DELETE"])
def privateShoppingList():
    user_name = auth.sessionGet("userName")
    if user_name is not None:
        return handleShoppingList(user_name)
    else:
        return auth.unauthorized()


def resolveShoppingListKey(list_id: str) -> str | None:
    """The list's redis key, None if access is denied. The own private list (bare
    username) is owner-only; shared lists are public-by-link under "shared:", so a
    shared id can never address a private list or a flask-session key."""
    user_name = auth.sessionGet("userName")
    if user_name is not None and list_id == user_name:
        return list_id
    if SHOPPING_LIST_ID_RE.fullmatch(list_id):
        return f"shared:{list_id}"
    return None


@bp.route("/shoppingLists/<string:list_id>", methods=["GET", "POST", "PUT", "DELETE"])
def publicShoppingList(list_id: str):
    key = resolveShoppingListKey(list_id)
    if key is None:
        return auth.unauthorized()
    return handleShoppingList(key)
