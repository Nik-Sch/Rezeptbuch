import hmac
import os
import threading

from flask import Blueprint, Response, request

from rezeptbuch import auth, db, images, validation
from rezeptbuch.errors import message
from rezeptbuch.payloads import RecipeIn
from rezeptbuch.responses import checksummed, empty, respond
from rezeptbuch.routes import push

bp = Blueprint("recipes", __name__)


@bp.get("/recipes")
@auth.loginRequired
def listRecipes() -> Response:
    return checksummed(
        "recipe", "recipes", lambda: db.recipes.forGroup(auth.user().groupId)
    )


@bp.post("/recipes")
@auth.writeAccess
def addRecipe() -> Response:
    user = auth.user()
    data = validation.body(RecipeIn)
    recipe = db.recipes.insert(user, data, data.images or [])
    groups = db.users.groupsByName()
    threading.Thread(
        target=push.notifyNewRecipe,
        kwargs={
            "recipe": recipe.model_dump(mode="json"),
            "exclude": auth.sessionGet("id"),
            "authorGroup": user.groupId,
            "groups": groups,
        },
    ).start()
    return respond(recipe)


@bp.get("/recipes/<int:recipeId>")
def getRecipe(recipeId: int) -> Response:
    """Only for the ui server, to render a shared recipe's preview."""
    secret = request.headers.get("express-secret", "")
    if not hmac.compare_digest(secret.encode(), os.environ["EXPRESS_SECRET"].encode()):
        return auth.unauthorized()
    recipe = db.recipes.get(recipeId)
    if recipe is None:
        return message(404, "Not found")
    return respond(recipe)


@bp.put("/recipes/<int:recipeId>")
@auth.writeAccess
def updateRecipe(recipeId: int) -> Response:
    user = auth.user()
    data = validation.body(RecipeIn)
    previous = db.recipes.imagesOf(user, recipeId) or []
    if not db.recipes.update(user, recipeId, data, data.images):
        return message(404, "No recipe updated")
    if data.images is not None:
        images.deleteUnused(user, set(previous) - set(data.images))
    return empty()


@bp.delete("/recipes/<int:recipeId>")
@auth.writeAccess
def deleteRecipe(recipeId: int) -> Response:
    user = auth.user()
    previous = db.recipes.imagesOf(user, recipeId) or []
    if not db.recipes.delete(user, recipeId):
        return message(404, "Not found")
    images.deleteUnused(user, previous)
    return empty(204)
