import hmac
import os
import threading

from flask import jsonify, make_response, request
from flask_restful import Resource, reqparse

from rezeptbuch import auth, db, restful
from rezeptbuch.images import deleteUnusedImages, parseImages
from rezeptbuch.routes import push


class RecipeListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "title", type=str, required=True, help="No title provided", location="json"
        )
        self.reqparse.add_argument(
            "categoryId",
            type=int,
            required=True,
            help="No category provided",
            location="json",
        )
        self.reqparse.add_argument(
            "ingredients",
            type=str,
            required=True,
            help="No ingredients provided",
            location="json",
        )
        self.reqparse.add_argument(
            "description",
            type=str,
            required=True,
            help="No description provided",
            location="json",
        )
        self.reqparse.add_argument(
            "images", type=str, action="append", required=False, location="json"
        )
        super(RecipeListAPI, self).__init__()

    def get(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        args = restful.checksumRequestParser.parse_args()
        return db.database.getRecipes(userName, args["checksum"])

    def post(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        images = parseImages(args["images"] or [])
        if images is None:
            return make_response(jsonify({"error": "Invalid images"}), 400)
        result = db.database.insertRecipe(
            userName,
            args["title"],
            args["categoryId"],
            args["ingredients"],
            args["description"],
            images,
        )
        if result is not None:
            t = threading.Thread(
                target=push.notifyNewRecipe,
                kwargs={
                    "recipe": result,
                    "exclude": auth.sessionGet("id", -1),
                    "author": userName,
                },
            )
            t.start()
            return result
        return make_response(
            jsonify({"error": "The recipe has not been inserted"}), 500
        )


class RecipeAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "title", type=str, required=True, help="No title provided", location="json"
        )
        self.reqparse.add_argument(
            "categoryId",
            type=int,
            required=True,
            help="No category provided",
            location="json",
        )
        self.reqparse.add_argument(
            "ingredients",
            type=str,
            required=True,
            help="No ingredients provided",
            location="json",
        )
        self.reqparse.add_argument(
            "description",
            type=str,
            required=True,
            help="No description provided",
            location="json",
        )
        self.reqparse.add_argument(
            "images", type=str, action="append", required=False, location="json"
        )

        super(RecipeAPI, self).__init__()

    # only for express to load the preview
    def get(self, recipeId: int):
        if "express-secret" in request.headers and hmac.compare_digest(
            request.headers["express-secret"].encode(),
            os.environ["EXPRESS_SECRET"].encode(),
        ):
            result = db.database.getRecipe(recipeId)
            if result is not None:
                return result
            return make_response(jsonify({"error": "Not found"}), 404)
        return auth.unauthorized()

    def put(self, recipeId: int):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        # absent (e.g. a client from before multiple images) keeps the stored ones
        images = None
        if "images" in (request.get_json(silent=True) or {}):
            images = parseImages(args["images"] or [])
            if images is None:
                return make_response(jsonify({"error": "Invalid images"}), 400)
        previous = db.database.getRecipeImages(userName, recipeId)
        result = db.database.updateRecipe(
            recipeId,
            userName,
            args["title"],
            args["categoryId"],
            args["ingredients"],
            args["description"],
            images,
        )
        if result:
            if images is not None:
                deleteUnusedImages(userName, set(previous) - set(images))
            return make_response("", 200)
        else:
            return make_response(jsonify({"error": "No recipe updated"}), 404)

    def delete(self, recipeId: int):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        images = db.database.getRecipeImages(userName, recipeId)
        result = db.database.deleteRecipe(userName, recipeId)
        if result == 0:
            return make_response("", 404)
        deleteUnusedImages(userName, images)
        return make_response("", 204)


restful.api.add_resource(RecipeListAPI, "/recipes", endpoint="recipes")
restful.api.add_resource(RecipeAPI, "/recipes/<int:recipeId>", endpoint="recipe")
