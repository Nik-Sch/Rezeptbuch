import json
from uuid import uuid4

from flask import Blueprint, jsonify, make_response, request

from rezeptbuch import auth
from rezeptbuch.config import UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.stores import clients

bp = Blueprint("uniqueRecipes", __name__)


@bp.route("/uniqueRecipes/<string:uuid>", methods=["GET"])
def getUniqueRecipe(uuid: str):
    if not clients.uniqueRecipes.exists(uuid):
        return make_response("", 404)
    return make_response(jsonify(json.loads(clients.uniqueRecipes.get(uuid))), 200)  # type: ignore


@bp.route("/uniqueRecipes", methods=["POST"])
def addUniqueRecipe():
    userName = auth.sessionGet("userName")
    if userName is None:
        return auth.unauthorized()
    requestData = request.json
    uuid = str(uuid4())
    clients.uniqueRecipes.set(uuid, json.dumps(requestData))
    clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS)
    return make_response(jsonify({"createdId": uuid}), 200)
