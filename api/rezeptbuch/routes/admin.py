from typing import cast

from flask import Blueprint, Response

from rezeptbuch import auth, db, validation
from rezeptbuch.config import PENDING_GROUP_ID, UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.errors import message
from rezeptbuch.models import UniqueRecipeLink
from rezeptbuch.payloads import AdminPassword, AdminUserPatch, GroupIn
from rezeptbuch.responses import empty, respond
from rezeptbuch.stores import push, sessions, shoppingLists, stats, uniqueRecipes

bp = Blueprint("admin", __name__, url_prefix="/admin")


@bp.get("/stats")
@auth.adminOnly
def getStats() -> Response:
    return respond(
        {
            "visits": stats.visits(),
            "activeUsers": stats.activeUsers(),
            "recipes": db.admin.recipesPerMonth(),
        }
    )


@bp.get("/users")
@auth.adminOnly
def listUsers() -> Response:
    return respond(db.admin.users())


@bp.patch("/users/<int:userId>")
@auth.adminOnly
def updateUser(userId: int) -> Response:
    data = validation.body(AdminUserPatch)
    if data.groupId is not None and not db.admin.groupExists(data.groupId):
        return message(400, "unknown group")
    if not db.admin.updateUser(userId, data.groupId, data.readOnly):
        return message(404, "unknown user")
    return empty(204)


@bp.put("/users/<int:userId>/password")
@auth.adminOnly
def setPassword(userId: int) -> Response:
    data = validation.body(AdminPassword)
    if not db.admin.setPassword(userId, data.password):
        return message(404, "unknown user")
    return empty(204)


@bp.delete("/users/<int:userId>")
@auth.adminOnly
def deleteUser(userId: int) -> Response:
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
    return empty(204)


def deleteUserRedisData(user: str):
    sessions.deleteUser(user)
    shoppingLists.deleteUser(user)
    stats.forgetList(user)
    push.deleteUser(user)


@bp.get("/groups")
@auth.adminOnly
def listGroups() -> Response:
    return respond(db.admin.groups())


@bp.post("/groups")
@auth.adminOnly
def addGroup() -> Response:
    data = validation.body(GroupIn)
    return respond({"id": db.admin.addGroup(data.name)}, 201)


@bp.delete("/groups/<int:groupId>")
@auth.adminOnly
def deleteGroup(groupId: int) -> Response:
    if groupId == PENDING_GROUP_ID:
        return message(400, "new users join this group")
    group = next((g for g in db.admin.groups() if g.id == groupId), None)
    if group is None:
        return message(404, "unknown group")
    if group.userCount > 0:
        return message(409, "the group still has users")
    db.admin.deleteGroup(groupId)
    return empty(204)


def sharedListSubscribers() -> dict[str, list[dict[str, object]]]:
    """Shared list id -> [{user, name}] of everyone subscribed to it."""
    subscribers: dict[str, list[dict[str, object]]] = {}
    for user, _, entry in shoppingLists.allRefs():
        listId = entry.get("id")
        # skips the private list and malformed entries
        if isinstance(listId, str) and shoppingLists.isSharedId(listId):
            subscribers.setdefault(listId, []).append(
                {"user": user, "name": entry.get("name")}
            )
    return subscribers


@bp.get("/shoppingLists")
@auth.adminOnly
def listSharedLists() -> Response:
    subscribers = sharedListSubscribers()
    ids = shoppingLists.sharedIds() | subscribers.keys()
    return respond(
        [
            {
                "id": listId,
                "itemCount": shoppingLists.itemCount(f"shared:{listId}"),
                "lastUpdated": stats.listUpdated(f"shared:{listId}"),
                "subscribers": subscribers.get(listId, []),
            }
            for listId in sorted(ids)
        ]
    )


@bp.delete("/shoppingLists/<string:listId>")
@auth.adminOnly
def deleteSharedList(listId: str) -> Response:
    if not shoppingLists.isSharedId(listId):
        return message(400, "not a shared list id")
    shoppingLists.removeSharedEverywhere(listId)
    stats.forgetList(f"shared:{listId}")
    return empty(204)


@bp.get("/uniqueRecipes")
@auth.adminOnly
def listUniqueRecipes() -> Response:
    links = [
        UniqueRecipeLink(id=uuid, title=_title(recipe), expiresIn=expiresIn)
        for uuid, recipe, expiresIn in uniqueRecipes.all()
    ]
    return respond(sorted(links, key=lambda link: link.expiresIn, reverse=True))


def _title(recipe: object) -> str | None:
    if not isinstance(recipe, dict):
        return None
    title = cast(dict[str, object], recipe).get("title")
    return title if isinstance(title, str) else None


@bp.post("/uniqueRecipes/<string:uuid>/extend")
@auth.adminOnly
def extendUniqueRecipe(uuid: str) -> Response:
    if not uniqueRecipes.extend(uuid):
        return message(404, "unknown link")
    return respond({"expiresIn": UNIQUE_RECIPE_TTL_SECONDS})
