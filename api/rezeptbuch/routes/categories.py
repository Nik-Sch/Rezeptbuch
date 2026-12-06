from flask import jsonify, make_response
from flask_restful import Resource, reqparse

from rezeptbuch import auth, db, restful


class CategoryListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "name", type=str, required=True, help="No title provided", location="json"
        )
        super(CategoryListAPI, self).__init__()

    def get(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        args = restful.checksumRequestParser.parse_args()
        return db.database.getCategories(userName, args["checksum"])

    def post(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        result = db.database.insertCategory(userName, args["name"])
        if result is not None:
            return result
        return make_response(jsonify({"error": "an error occurred"}), 501)


restful.api.add_resource(CategoryListAPI, "/categories", endpoint="categories")
