from typing import Any, Literal, cast
from uuid import uuid4

from flask import Response, jsonify, make_response, request, session
from flask_httpauth import HTTPBasicAuth
from passlib.hash import pbkdf2_sha256  # pyright: ignore[reportAttributeAccessIssue]

from rezeptbuch import db
from rezeptbuch.config import LOGIN_FAILURE_WINDOW_SECONDS, LOGIN_MAX_FAILURES
from rezeptbuch.log import getLogger
from rezeptbuch.stores import clients

logger = getLogger("recipes.auth")

basicAuth = HTTPBasicAuth()

# verified when the user doesn't exist, so response time doesn't reveal usernames
DUMMY_PASSWORD_HASH = pbkdf2_sha256.hash(str(uuid4()))

# redis hash with per-field expiry (HEXPIRE, redis >= 7.4)
LOGIN_FAILURES_HASH = "loginFailures"


@basicAuth.verify_password
def verify_password(username: str, password: str):
    # per client ip: a per-username limit would let anyone lock out a user
    field = request.remote_addr or "unknown"
    failures = clients.security.hget(LOGIN_FAILURES_HASH, field)
    if failures is not None and int(cast(str, failures)) >= LOGIN_MAX_FAILURES:
        logger.warning("login throttled for %s", field)
        return False
    hash = db.database.getPasswordHash(username)
    valid = pbkdf2_sha256.verify(password, hash or DUMMY_PASSWORD_HASH)
    if hash is not None and valid:
        return True
    pipe = clients.security.pipeline()
    pipe.hincrby(LOGIN_FAILURES_HASH, field, 1)
    pipe.hexpire(LOGIN_FAILURES_HASH, LOGIN_FAILURE_WINDOW_SECONDS, field, nx=True)
    pipe.execute()
    return False


@basicAuth.error_handler
def unauthorized():
    session["userName"] = None
    session["id"] = None
    return make_response(jsonify({"message": "Unauthorized access"}), 401)


def sessionGet(key: Literal["userName", "id"], default: Any = None):
    return session.get(key, default)  # type: ignore


def requireAdmin() -> Response | None:
    """The error response unless the session user is an admin."""
    userName = sessionGet("userName")
    if userName is None:
        return unauthorized()
    if not db.database.isAdmin(userName):
        return make_response(jsonify({"message": "Admins only"}), 403)
    return None
