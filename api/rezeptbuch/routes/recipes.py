import hmac
import os
import threading

from flask import Blueprint, request
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, db, images, validation
from rezeptbuch.config import MAX_RECIPE_IMAGES
from rezeptbuch.errors import message
from rezeptbuch.payloads import RecipeImagesIn, RecipeIn
from rezeptbuch.responses import checksummed, respond
from rezeptbuch.routes import push

bp = Blueprint("recipes", __name__)


@bp.get("/recipes")
@auth.loginRequired
def listRecipes() -> ResponseReturnValue:
    return checksummed(
        "recipe", "recipes", lambda: db.recipes.forGroup(auth.user().groupId)
    )


@bp.post("/recipes")
@auth.writeAccess
def addRecipe() -> ResponseReturnValue:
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
def getRecipe(recipeId: int) -> ResponseReturnValue:
    """Only for the ui server, to render a shared recipe's preview."""
    secret = request.headers.get("express-secret", "")
    if not hmac.compare_digest(secret.encode(), os.environ["EXPRESS_SECRET"].encode()):
        return auth.unauthorized()
    recipe = db.recipes.get(recipeId)
    if recipe is None:
        return message(404, "Not found")
    return respond(recipe)


@bp.post("/recipes/<int:recipeId>/images")
@auth.writeAccess
def appendImages(recipeId: int) -> ResponseReturnValue:
    user = auth.user()
    data = validation.body(RecipeImagesIn)
    recipe = db.recipes.lockForGroup(user.groupId, recipeId)
    if recipe is None:
        return message(404, "Not found")
    additions = [name for name in data.images if name not in recipe.images]
    if len(recipe.images) + len(additions) > MAX_RECIPE_IMAGES:
        return message(409, "Too many images")
    if not all(images.uploadedBy(user, name) for name in additions):
        return message(400, "Invalid upload")
    if additions:
        merged = recipe.images + additions
        db.recipes.setImages(recipeId, merged)
        recipe = recipe.model_copy(update={"images": merged})
    return respond(recipe)


@bp.put("/recipes/<int:recipeId>")
@auth.writeAccess
def updateRecipe(recipeId: int) -> ResponseReturnValue:
    user = auth.user()
    data = validation.body(RecipeIn)
    previous = db.recipes.imagesOf(user, recipeId)
    if previous is None:
        return message(404, "No recipe updated")
    updated = data.images
    original = data.originalImages
    if updated is not None and original is not None:
        if previous[: len(original)] != original:
            return message(409, "Recipe images changed")
        updated = list(dict.fromkeys(updated + previous[len(original) :]))
        if len(updated) > MAX_RECIPE_IMAGES:
            return message(409, "Too many images")
    if not db.recipes.update(user, recipeId, data, updated):
        return message(404, "No recipe updated")
    if updated is not None:
        images.deleteUnused(user, set(previous) - set(updated))
    return ""


@bp.delete("/recipes/<int:recipeId>")
@auth.writeAccess
def deleteRecipe(recipeId: int) -> ResponseReturnValue:
    user = auth.user()
    previous = db.recipes.imagesOf(user, recipeId) or []
    if not db.recipes.delete(user, recipeId):
        return message(404, "Not found")
    images.deleteUnused(user, previous)
    return "", 204
