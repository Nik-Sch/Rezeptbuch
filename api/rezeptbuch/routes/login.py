from datetime import UTC, datetime
from uuid import uuid4

from flask import Blueprint, session
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, clients, db
from rezeptbuch.responses import respond

bp = Blueprint("login", __name__)


@bp.get("/test-uptime")
@auth.basicAuth.login_required
def testUptime() -> ResponseReturnValue:
    # login requires db connection, check if redis is also reachable
    clients.shoppingLists.ping()
    return ""


@bp.get("/login")
@auth.basicAuth.login_required
def login() -> ResponseReturnValue:
    session["userName"] = auth.basicAuth.username()
    session["id"] = str(uuid4())
    return respond({"message": "Logged in"})


@bp.get("/logout")
def logout() -> ResponseReturnValue:
    session["userName"] = None
    session["id"] = None
    return respond({})


@bp.get("/status")
@auth.loginRequired
def status() -> ResponseReturnValue:
    user = auth.user()
    db.users.touchLastSeen(user.id)
    # HyperLogLog: counts distinct monthly users without storing their names
    clients.stats.pfadd(f"active:{datetime.now(UTC).strftime('%Y-%m')}", user.user)
    return respond(
        {"username": user.user, "write": not user.readOnly, "admin": user.isAdmin}
    )
