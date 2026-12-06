from flask import Blueprint, Response

from rezeptbuch import auth, validation
from rezeptbuch.payloads import UniqueRecipe
from rezeptbuch.responses import empty, respond
from rezeptbuch.stores import uniqueRecipes

bp = Blueprint("uniqueRecipes", __name__)


@bp.get("/uniqueRecipes/<string:uuid>")
def get(uuid: str) -> Response:
    recipe = uniqueRecipes.get(uuid)
    if recipe is None:
        return empty(404)
    return respond(recipe)


@bp.post("/uniqueRecipes")
@auth.loginRequired
def add() -> Response:
    return respond({"createdId": uniqueRecipes.add(validation.body(UniqueRecipe))})
