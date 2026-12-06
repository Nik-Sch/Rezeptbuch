from flask import jsonify, make_response
from flask_restful import Resource, reqparse

from rezeptbuch import auth, db, restful


class CommentListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "text", type=str, required=True, help="No text provided", location="json"
        )
        self.reqparse.add_argument(
            "recipeId",
            type=int,
            required=True,
            help="No recipe provided",
            location="json",
        )

    def get(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        args = restful.checksumRequestParser.parse_args()
        return db.database.getComments(userName, args["checksum"])

    def post(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        try:
            return db.database.addComment(userName, args["text"], args["recipeId"])
        except Exception as e:
            return make_response(jsonify({"error": str(e)}), 500)


class CommentAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "text", type=str, required=True, help="No text provided", location="json"
        )

    def get(self, commentId: int):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        result = db.database.getComment(userName, commentId)
        if result is not None:
            return result
        return make_response(jsonify({"error": "Not found"}), 404)
        return

    def put(self, commentId: int):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        if db.database.updateComment(userName, commentId, args["text"]):
            return make_response("", 200)
        else:
            return make_response(jsonify({"error": "No comment updated"}), 404)

    def delete(self, commentId: int):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        result = db.database.deleteComment(userName, commentId)
        if result == 0:
            return make_response("", 404)
        return make_response("", 204)


restful.api.add_resource(CommentListAPI, "/comments", endpoint="comments")
restful.api.add_resource(CommentAPI, "/comments/<int:commentId>", endpoint="comment")
