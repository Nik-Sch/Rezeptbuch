from collections.abc import Callable
from functools import wraps
from typing import Literal, cast

from flask import Response, g, request, session
from flask.typing import ResponseReturnValue
from flask_httpauth import HTTPBasicAuth

from rezeptbuch import db, passwords
from rezeptbuch.errors import message
from rezeptbuch.log import getLogger
from rezeptbuch.models import CurrentUser
from rezeptbuch.stores import security

logger = getLogger("recipes.auth")

basicAuth = HTTPBasicAuth()


@basicAuth.verify_password
def verify_password(username: str, password: str) -> bool:
    # per client ip: a per-username limit would let anyone lock out a user
    ip = request.remote_addr or "unknown"
    if security.loginThrottled(ip):
        logger.warning("login throttled for %s", ip)
        return False
    hashed = db.users.passwordHash(username)
    valid = passwords.verify(password, hashed or passwords.DUMMY_HASH)
    if hashed is not None and valid:
        return True
    security.recordLoginFailure(ip)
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


def _requireUser[**P](
    check: Callable[[CurrentUser], Response | None],
) -> Callable[[Callable[P, ResponseReturnValue]], Callable[P, ResponseReturnValue]]:
    def decorator(
        view: Callable[P, ResponseReturnValue],
    ) -> Callable[P, ResponseReturnValue]:
        @wraps(view)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> ResponseReturnValue:
            current = currentUser()
            if current is None:
                return unauthorized()
            if (denied := check(current)) is not None:
                return denied
            return view(*args, **kwargs)

        return wrapper

    return decorator


loginRequired = _requireUser(lambda _: None)
writeAccess = _requireUser(
    lambda u: message(403, "no write access") if u.readOnly else None
)
adminOnly = _requireUser(lambda u: None if u.isAdmin else message(403, "Admins only"))
