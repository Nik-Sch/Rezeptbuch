from flask import Blueprint, Response

from rezeptbuch import auth, db, validation
from rezeptbuch.errors import message
from rezeptbuch.payloads import UserRegister
from rezeptbuch.responses import checksummed, respond

bp = Blueprint("users", __name__)


@bp.get("/users")
@auth.loginRequired
def listUsers() -> Response:
    return checksummed("user", "users", lambda: db.users.inGroup(auth.user().groupId))


@bp.post("/users")
def register() -> Response:
    data = validation.body(UserRegister)
    if not db.users.add(data.username, data.password):
        return message(409, "The username already exists, try another one.")
    return respond({})
