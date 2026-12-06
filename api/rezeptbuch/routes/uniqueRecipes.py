"""Redis db 1: recipe snapshots shared by link, uuid -> json, expiring."""

import json
from uuid import uuid4

from flask import Blueprint
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, clients, validation
from rezeptbuch.config import UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.payloads import UniqueRecipe
from rezeptbuch.responses import respond

bp = Blueprint("uniqueRecipes", __name__)


@bp.get("/uniqueRecipes/<string:uuid>")
def get(uuid: str) -> ResponseReturnValue:
    raw = clients.uniqueRecipes.get(uuid)
    if raw is None:
        return "", 404
    return respond(json.loads(raw))


@bp.post("/uniqueRecipes")
@auth.loginRequired
def add() -> ResponseReturnValue:
    recipe = validation.body(UniqueRecipe)
    uuid = str(uuid4())
    clients.uniqueRecipes.set(uuid, json.dumps(recipe.root))
    clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS)
    return respond({"createdId": uuid})
