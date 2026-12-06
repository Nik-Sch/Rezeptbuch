from flask import Blueprint
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, db, validation
from rezeptbuch.errors import message
from rezeptbuch.payloads import UserRegister
from rezeptbuch.responses import checksummed, respond

bp = Blueprint("users", __name__)


@bp.get("/users")
@auth.loginRequired
def listUsers() -> ResponseReturnValue:
    return checksummed("user", "users", lambda: db.users.inGroup(auth.user().groupId))


@bp.post("/users")
def register() -> ResponseReturnValue:
    data = validation.body(UserRegister)
    if not db.users.add(data.username, auth.hashPassword(data.password)):
        return message(409, "The username already exists, try another one.")
    return respond({})
