import json
from collections.abc import Iterator
from typing import Any, cast

from flask import Blueprint, current_app
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, clients, db, validation
from rezeptbuch.config import PENDING_GROUP_ID, UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.errors import message
from rezeptbuch.models import UniqueRecipeLink
from rezeptbuch.payloads import AdminPassword, AdminUserPatch, GroupIn
from rezeptbuch.responses import respond
from rezeptbuch.routes.push import subscriptions
from rezeptbuch.routes.shoppingLists import LIST_UPDATED_KEY, SHARED_ID_RE

bp = Blueprint("admin", __name__, url_prefix="/admin")


@bp.get("/stats")
@auth.adminOnly
def getStats() -> ResponseReturnValue:
    visitKeys = sorted(cast(Iterator[str], clients.stats.scan_iter("stats:*")))
    activeKeys = sorted(cast(Iterator[str], clients.stats.scan_iter("active:*")))
    return respond(
        {
            "visits": {
                key.removeprefix("stats:"): {
                    field: int(count)
                    for field, count in cast(
                        dict[str, str], clients.stats.hgetall(key)
                    ).items()
                }
                for key in visitKeys
            },
            "activeUsers": {
                key.removeprefix("active:"): clients.stats.pfcount(key)
                for key in activeKeys
            },
            "recipes": db.admin.recipesPerMonth(),
        }
    )


@bp.get("/users")
@auth.adminOnly
def listUsers() -> ResponseReturnValue:
    return respond(db.admin.users())


@bp.patch("/users/<int:userId>")
@auth.adminOnly
def updateUser(userId: int) -> ResponseReturnValue:
    data = validation.body(AdminUserPatch)
    if data.groupId is not None and not db.admin.groupExists(data.groupId):
        return message(400, "unknown group")
    if not db.admin.updateUser(userId, data.groupId, data.readOnly):
        return message(404, "unknown user")
    return "", 204


@bp.put("/users/<int:userId>/password")
@auth.adminOnly
def setPassword(userId: int) -> ResponseReturnValue:
    data = validation.body(AdminPassword)
    if not db.admin.setPassword(userId, auth.hashPassword(data.password)):
        return message(404, "unknown user")
    return "", 204


@bp.delete("/users/<int:userId>")
@auth.adminOnly
def deleteUser(userId: int) -> ResponseReturnValue:
    user = db.admin.user(userId)
    if user is None:
        return message(404, "unknown user")
    if user.isAdmin:
        return message(400, "admins cannot be deleted")
    # recipes, comments and categories reference the user (categories are shared
    # by the group), so only users without any of them can go
    if user.recipeCount + user.commentCount + user.categoryCount > 0:
        return message(409, "the user still owns content")
    db.admin.deleteUser(userId)
    deleteUserRedisData(user.user)
    return "", 204


def deleteUserRedisData(user: str):
    """Sessions (so a re-registered name can't inherit them), lists and pushes."""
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
    clients.shoppingLists.delete(f"lists:{user}", user)
    clients.stats.zrem(LIST_UPDATED_KEY, user)
    for key, value in subscriptions():
        if value.get("userName") == user:
            clients.notifications.delete(key)


@bp.get("/groups")
@auth.adminOnly
def listGroups() -> ResponseReturnValue:
    return respond(db.admin.groups())


@bp.post("/groups")
@auth.adminOnly
def addGroup() -> ResponseReturnValue:
    data = validation.body(GroupIn)
    return respond({"id": db.admin.addGroup(data.name)}, 201)


@bp.delete("/groups/<int:groupId>")
@auth.adminOnly
def deleteGroup(groupId: int) -> ResponseReturnValue:
    if groupId == PENDING_GROUP_ID:
        return message(400, "new users join this group")
    group = next((g for g in db.admin.groups() if g.id == groupId), None)
    if group is None:
        return message(404, "unknown group")
    if group.userCount > 0:
        return message(409, "the group still has users")
    db.admin.deleteGroup(groupId)
    return "", 204


def listRefs() -> Iterator[tuple[str, str, Any]]:
    """(user, raw, parsed) of every entry in every user's list of shopping lists."""
    for key in cast(Iterator[str], clients.shoppingLists.scan_iter("lists:*")):
        for raw in cast(list[str], clients.shoppingLists.lrange(key, 0, -1)):
            yield key.removeprefix("lists:"), raw, json.loads(raw)


@bp.get("/shoppingLists")
@auth.adminOnly
def listSharedLists() -> ResponseReturnValue:
    subscribers: dict[str, list[dict[str, object]]] = {}
    for user, _, entry in listRefs():
        listId = entry.get("id")
        # skips the private list and malformed entries
        if isinstance(listId, str) and SHARED_ID_RE.fullmatch(listId):
            subscribers.setdefault(listId, []).append(
                {"user": user, "name": entry.get("name")}
            )
    keys = cast(Iterator[str], clients.shoppingLists.scan_iter("shared:*"))
    ids = {key.removeprefix("shared:") for key in keys} | subscribers.keys()
    lists: list[dict[str, object]] = []
    for listId in sorted(ids):
        updated = clients.stats.zscore(LIST_UPDATED_KEY, f"shared:{listId}")
        lists.append(
            {
                "id": listId,
                "itemCount": clients.shoppingLists.hlen(f"shared:{listId}"),
                "lastUpdated": None if updated is None else int(updated),
                "subscribers": subscribers.get(listId, []),
            }
        )
    return respond(lists)


@bp.delete("/shoppingLists/<string:listId>")
@auth.adminOnly
def deleteSharedList(listId: str) -> ResponseReturnValue:
    if not SHARED_ID_RE.fullmatch(listId):
        return message(400, "not a shared list id")
    for user, raw, entry in listRefs():
        if entry.get("id") == listId:
            clients.shoppingLists.lrem(f"lists:{user}", 0, raw)
    clients.shoppingLists.delete(f"shared:{listId}")
    clients.stats.zrem(LIST_UPDATED_KEY, f"shared:{listId}")
    return "", 204


@bp.get("/feedback")
@auth.adminOnly
def listFeedback() -> ResponseReturnValue:
    return respond(db.feedback.all())


@bp.delete("/feedback/<int:feedbackId>")
@auth.adminOnly
def deleteFeedback(feedbackId: int) -> ResponseReturnValue:
    if not db.feedback.delete(feedbackId):
        return message(404, "unknown feedback")
    return "", 204


@bp.get("/uniqueRecipes")
@auth.adminOnly
def listUniqueRecipes() -> ResponseReturnValue:
    links: list[UniqueRecipeLink] = []
    for key in cast(Iterator[bytes], clients.uniqueRecipes.scan_iter()):
        raw = cast(bytes | None, clients.uniqueRecipes.get(key))
        if raw is None:  # expired since the scan
            continue
        recipe = json.loads(raw)
        title = (
            cast(dict[str, object], recipe).get("title")
            if isinstance(recipe, dict)
            else None
        )
        links.append(
            UniqueRecipeLink(
                id=key.decode(),
                title=title if isinstance(title, str) else None,
                expiresIn=clients.uniqueRecipes.ttl(key),
            )
        )
    return respond(sorted(links, key=lambda link: link.expiresIn, reverse=True))


@bp.post("/uniqueRecipes/<string:uuid>/extend")
@auth.adminOnly
def extendUniqueRecipe(uuid: str) -> ResponseReturnValue:
    if not clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS):
        return message(404, "unknown link")
    return respond({"expiresIn": UNIQUE_RECIPE_TTL_SECONDS})
