from uuid import uuid4

from flask import Blueprint, Response, session

from rezeptbuch import auth, db
from rezeptbuch.responses import empty, respond
from rezeptbuch.stores import clients, stats

bp = Blueprint("login", __name__)


@bp.get("/test-uptime")
@auth.basicAuth.login_required
def testUptime() -> Response:
    # login requires db connection, check if redis is also reachable
    clients.shoppingLists.ping()
    return empty()


@bp.get("/login")
@auth.basicAuth.login_required
def login() -> Response:
    session["userName"] = auth.basicAuth.username()
    session["id"] = str(uuid4())
    return respond({"message": "Logged in"})


@bp.get("/logout")
def logout() -> Response:
    session["userName"] = None
    session["id"] = None
    return respond({})


@bp.get("/status")
@auth.loginRequired
def status() -> Response:
    user = auth.user()
    db.users.touchLastSeen(user.id)
    stats.markActive(user.user)
    return respond(
        {"username": user.user, "write": not user.readOnly, "admin": user.isAdmin}
    )
