from collections.abc import Callable
from functools import wraps
from typing import Literal, cast
from uuid import uuid4

from flask import Response, g, request, session
from flask.typing import ResponseReturnValue
from flask_httpauth import HTTPBasicAuth
from passlib.hash import pbkdf2_sha256  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]

from rezeptbuch import clients, db
from rezeptbuch.config import LOGIN_FAILURE_WINDOW_SECONDS, LOGIN_MAX_FAILURES
from rezeptbuch.errors import message
from rezeptbuch.log import getLogger
from rezeptbuch.models import CurrentUser

logger = getLogger("recipes.auth")

basicAuth = HTTPBasicAuth()

# redis hash client ip -> failures, with per-field expiry (HEXPIRE, redis >= 7.4)
LOGIN_FAILURES_HASH = "loginFailures"

type View = Callable[..., ResponseReturnValue]


def hashPassword(password: str) -> str:
    return cast(str, pbkdf2_sha256.hash(password))


# verified when the user doesn't exist, so response time doesn't reveal usernames
DUMMY_HASH = hashPassword(str(uuid4()))


@basicAuth.verify_password
def verify_password(username: str, password: str) -> bool:
    # per client ip: a per-username limit would let anyone lock out a user
    ip = request.remote_addr or "unknown"
    failures = cast(str | None, clients.security.hget(LOGIN_FAILURES_HASH, ip))
    if failures is not None and int(failures) >= LOGIN_MAX_FAILURES:
        logger.warning("login throttled for %s", ip)
        return False
    hashed = db.users.passwordHash(username)
    valid = cast(bool, pbkdf2_sha256.verify(password, hashed or DUMMY_HASH))
    if hashed is not None and valid:
        return True
    pipe = clients.security.pipeline()
    pipe.hincrby(LOGIN_FAILURES_HASH, ip, 1)
    pipe.hexpire(LOGIN_FAILURES_HASH, LOGIN_FAILURE_WINDOW_SECONDS, ip, nx=True)
    pipe.execute()
    return False


@basicAuth.error_handler
def unauthorized() -> Response:
    session["userName"] = None
    session["id"] = None
    return message(401, "Unauthorized access")


def sessionGet(key: Literal["userName", "id"]) -> str | None:
    return cast(str | None, session.get(key))


def currentUser() -> CurrentUser | None:
    """The session's user, looked up once per request."""
    if "user" not in g:
        name = sessionGet("userName")
        g.user = None if name is None else db.users.byName(name)
    return cast(CurrentUser | None, g.user)


def user() -> CurrentUser:
    """The user of a view behind one of the decorators below."""
    current = currentUser()
    assert current is not None
    return current


def loginRequired(view: View) -> View:
    @wraps(view)
    def wrapper(*args: object, **kwargs: object) -> ResponseReturnValue:
        if currentUser() is None:
            return unauthorized()
        return view(*args, **kwargs)

    return wrapper


def writeAccess(view: View) -> View:
    @wraps(view)
    def wrapper(*args: object, **kwargs: object) -> ResponseReturnValue:
        current = currentUser()
        if current is None:
            return unauthorized()
        if current.readOnly:
            return message(403, "no write access")
        return view(*args, **kwargs)

    return wrapper


def adminOnly(view: View) -> View:
    @wraps(view)
    def wrapper(*args: object, **kwargs: object) -> ResponseReturnValue:
        current = currentUser()
        if current is None:
            return unauthorized()
        if not current.isAdmin:
            return message(403, "Admins only")
        return view(*args, **kwargs)

    return wrapper
