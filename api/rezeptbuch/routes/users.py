from flask import jsonify, make_response
from flask_restful import Resource, reqparse

from rezeptbuch import auth, db, restful
from rezeptbuch.config import MAX_USERNAME_BYTES


class UserListAPI(Resource):
    def get(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        args = restful.checksumRequestParser.parse_args()
        return db.database.getUsers(userName, args["checksum"])

    def post(self):
        reqParser = reqparse.RequestParser()
        reqParser.add_argument(
            "username",
            type=str,
            required=True,
            help="No username provided",
            location="json",
        )
        reqParser.add_argument(
            "password",
            type=str,
            required=True,
            help="No password provided",
            location="json",
        )
        args = reqParser.parse_args()
        username: str = args["username"]
        if len(username) < 3:
            return make_response(
                jsonify({"message": "The username is too short (3 chars minimum)."}),
                400,
            )
        if len(username.encode()) > MAX_USERNAME_BYTES:
            return make_response(
                jsonify({"message": "The username is too long."}),
                400,
            )
        # ':' would let a username address other redis keys (session:, shared:, ...)
        if (
            username != username.strip()
            or ":" in username
            or not username.isprintable()
        ):
            return make_response(
                jsonify(
                    {
                        "message": "The username must not contain ':', control "
                        "characters or leading/trailing spaces."
                    }
                ),
                400,
            )
        if len(args["password"]) < 8:
            return make_response(
                jsonify({"message": "The password is too short (8 chars minimum)."}),
                400,
            )
        if db.database.addUser(username, args["password"]):
            return make_response(jsonify({}), 200)
        else:
            return make_response(
                jsonify({"message": "The username already exists, try another one."}),
                409,
            )


restful.api.add_resource(UserListAPI, "/users", endpoint="users")
