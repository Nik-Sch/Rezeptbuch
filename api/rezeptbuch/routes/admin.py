import json
from collections.abc import Iterable
from typing import Any, cast

import redis
from flask import Blueprint, current_app, jsonify, make_response, request

from rezeptbuch import auth, db
from rezeptbuch.config import PENDING_GROUP_ID, UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.routes.shoppingLists import LIST_UPDATED_KEY, SHOPPING_LIST_ID_RE
from rezeptbuch.stores import clients

bp = Blueprint("admin", __name__)


@bp.route("/admin/stats", methods=["GET"])
def adminStats():
    if (denied := auth.requireAdmin()) is not None:
        return denied
    visits = {
        key.removeprefix("stats:"): {
            field: int(count)
            for field, count in cast(dict, clients.stats.hgetall(key)).items()
        }
        for key in sorted(cast(Iterable[str], clients.stats.scan_iter("stats:*")))
    }
    activeUsers = {
        key.removeprefix("active:"): cast(int, clients.stats.pfcount(key))
        for key in sorted(cast(Iterable[str], clients.stats.scan_iter("active:*")))
    }
    return make_response(
        jsonify(
            {
                "visits": visits,
                "activeUsers": activeUsers,
                "recipes": db.database.recipesPerMonth(),
            }
        ),
        200,
    )


@bp.route("/admin/users", methods=["GET"])
def adminUsers():
    if (denied := auth.requireAdmin()) is not None:
        return denied
    return make_response(jsonify(db.database.adminListUsers()), 200)


@bp.route("/admin/users/<int:userId>", methods=["PATCH"])
def adminUpdateUser(userId: int):
    if (denied := auth.requireAdmin()) is not None:
        return denied
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return make_response(jsonify({"message": "expected a json object"}), 400)
    data = cast(dict[str, Any], data)
    groupId = data.get("groupId")
    readOnly = data.get("readOnly")
    # bool is an int subclass; a group id must be a real int
    if groupId is not None and (
        type(groupId) is not int or not db.database.groupExists(groupId)
    ):
        return make_response(jsonify({"message": "unknown group"}), 400)
    if readOnly is not None and not isinstance(readOnly, bool):
        return make_response(jsonify({"message": "readOnly must be a bool"}), 400)
    if not db.database.adminUpdateUser(userId, groupId, readOnly):
        return make_response(jsonify({"message": "unknown user"}), 404)
    return make_response("", 204)


@bp.route("/admin/users/<int:userId>/password", methods=["PUT"])
def adminSetPassword(userId: int):
    if (denied := auth.requireAdmin()) is not None:
        return denied
    data = request.get_json(silent=True)
    password = data.get("password") if isinstance(data, dict) else None
    if not isinstance(password, str) or len(password) < 8:
        return make_response(
            jsonify({"message": "The password is too short (8 chars minimum)."}), 400
        )
    if not db.database.adminSetPassword(userId, password):
        return make_response(jsonify({"message": "unknown user"}), 404)
    return make_response("", 204)


@bp.route("/admin/groups", methods=["GET", "POST"])
def adminGroups():
    if (denied := auth.requireAdmin()) is not None:
        return denied
    if request.method == "GET":
        return make_response(jsonify(db.database.adminListGroups()), 200)
    data = request.get_json(silent=True)
    name = data.get("name") if isinstance(data, dict) else None
    if not isinstance(name, str) or not name.strip():
        return make_response(jsonify({"message": "expected a name"}), 400)
    return make_response(jsonify({"id": db.database.adminAddGroup(name.strip())}), 201)


@bp.route("/admin/groups/<int:groupId>", methods=["DELETE"])
def adminDeleteGroup(groupId: int):
    if (denied := auth.requireAdmin()) is not None:
        return denied
    if groupId == PENDING_GROUP_ID:
        return make_response(jsonify({"message": "new users join this group"}), 400)
    group = next((g for g in db.database.adminListGroups() if g["id"] == groupId), None)
    if group is None:
        return make_response(jsonify({"message": "unknown group"}), 404)
    if group["userCount"] > 0:
        return make_response(jsonify({"message": "the group still has users"}), 409)
    db.database.adminDeleteGroup(groupId)
    return make_response("", 204)


@bp.route("/admin/users/<int:userId>", methods=["DELETE"])
def adminDeleteUser(userId: int):
    if (denied := auth.requireAdmin()) is not None:
        return denied
    user = db.database.adminGetUser(userId)
    if user is None:
        return make_response(jsonify({"message": "unknown user"}), 404)
    if user["isAdmin"]:
        return make_response(jsonify({"message": "admins cannot be deleted"}), 400)
    # recipes, comments and categories reference the user (categories are shared
    # by the group), so only users without any of them can go
    if user["recipeCount"] + user["commentCount"] + user["categoryCount"] > 0:
        return make_response(jsonify({"message": "the user still owns content"}), 409)
    db.database.adminDeleteUser(userId)
    deleteUserRedisData(user["user"])
    return make_response("", 204)


def deleteUserRedisData(userName: str):
    """Sessions (so a re-registered name can't inherit them), lists and pushes."""
    sessions = cast(redis.Redis, current_app.config["SESSION_REDIS"])
    serializer = current_app.session_interface.serializer  # type: ignore[attr-defined]
    for key in cast(Iterable[bytes], sessions.scan_iter("session:*")):
        raw = sessions.get(key)
        try:
            data = serializer.decode(raw) if raw is not None else {}
        except Exception:
            continue
        if data.get("userName") == userName:
            sessions.delete(key)
    clients.shoppingLists.delete(f"lists:{userName}", userName)
    clients.stats.zrem(LIST_UPDATED_KEY, userName)
    for key in cast(Iterable[bytes], clients.notifications.scan_iter()):
        raw = clients.notifications.get(key)
        if raw is not None and json.loads(cast(bytes, raw)).get("userName") == userName:
            clients.notifications.delete(key)


def sharedListSubscribers() -> dict[str, list[dict[str, str]]]:
    """Shared list id -> [{user, name}] of everyone subscribed to it."""
    subscribers: dict[str, list[dict[str, str]]] = {}
    for key in cast(Iterable[str], clients.shoppingLists.scan_iter("lists:*")):
        user = key.removeprefix("lists:")
        for raw in cast(list[str], clients.shoppingLists.lrange(key, 0, -1)):
            entry = json.loads(raw)
            list_id = entry.get("id")
            # skips the private list and malformed entries
            if isinstance(list_id, str) and SHOPPING_LIST_ID_RE.fullmatch(list_id):
                subscribers.setdefault(list_id, []).append(
                    {"user": user, "name": entry.get("name")}
                )
    return subscribers


@bp.route("/admin/shoppingLists", methods=["GET"])
def adminShoppingLists():
    if (denied := auth.requireAdmin()) is not None:
        return denied
    subscribers = sharedListSubscribers()
    ids = {
        key.removeprefix("shared:")
        for key in cast(Iterable[str], clients.shoppingLists.scan_iter("shared:*"))
    } | subscribers.keys()
    lists = []
    for list_id in sorted(ids):
        updated = clients.stats.zscore(LIST_UPDATED_KEY, f"shared:{list_id}")
        lists.append(
            {
                "id": list_id,
                "itemCount": clients.shoppingLists.hlen(f"shared:{list_id}"),
                "lastUpdated": None if updated is None else int(cast(float, updated)),
                "subscribers": subscribers.get(list_id, []),
            }
        )
    return make_response(jsonify(lists), 200)


@bp.route("/admin/shoppingLists/<string:list_id>", methods=["DELETE"])
def adminDeleteShoppingList(list_id: str):
    if (denied := auth.requireAdmin()) is not None:
        return denied
    if not SHOPPING_LIST_ID_RE.fullmatch(list_id):
        return make_response(jsonify({"message": "not a shared list id"}), 400)
    for key in cast(Iterable[str], clients.shoppingLists.scan_iter("lists:*")):
        for raw in cast(list[str], clients.shoppingLists.lrange(key, 0, -1)):
            if json.loads(raw).get("id") == list_id:
                clients.shoppingLists.lrem(key, 0, raw)
    clients.shoppingLists.delete(f"shared:{list_id}")
    clients.stats.zrem(LIST_UPDATED_KEY, f"shared:{list_id}")
    return make_response("", 204)


@bp.route("/admin/uniqueRecipes", methods=["GET"])
def adminUniqueRecipes():
    if (denied := auth.requireAdmin()) is not None:
        return denied
    recipes = []
    for key in cast(Iterable[bytes], clients.uniqueRecipes.scan_iter()):
        raw = clients.uniqueRecipes.get(key)
        if raw is None:  # expired since the scan
            continue
        recipe = json.loads(cast(bytes, raw))
        recipes.append(
            {
                "id": key.decode(),
                "title": recipe.get("title") if isinstance(recipe, dict) else None,
                "expiresIn": cast(int, clients.uniqueRecipes.ttl(key)),
            }
        )
    recipes.sort(key=lambda r: r["expiresIn"], reverse=True)
    return make_response(jsonify(recipes), 200)


@bp.route("/admin/uniqueRecipes/<string:uuid>/extend", methods=["POST"])
def adminExtendUniqueRecipe(uuid: str):
    """Resets the link's expiry to the full lifetime of a new link."""
    if (denied := auth.requireAdmin()) is not None:
        return denied
    if not clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS):
        return make_response(jsonify({"message": "unknown link"}), 404)
    return make_response(jsonify({"expiresIn": UNIQUE_RECIPE_TTL_SECONDS}), 200)
