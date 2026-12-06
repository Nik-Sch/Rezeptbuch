from datetime import UTC, datetime
from uuid import uuid4

from flask import Blueprint, jsonify, make_response, session

from rezeptbuch import auth, db
from rezeptbuch.stores import clients

bp = Blueprint("login", __name__)


@bp.route("/test-uptime", methods=["GET"])
@auth.basicAuth.login_required
def test_uptime():
    # login requires db connection, check if redis is also reachable
    clients.shoppingLists.ping()
    return "", 200


@bp.route("/login", methods=["GET"])
@auth.basicAuth.login_required
def login():
    session["userName"] = auth.basicAuth.username()
    session["id"] = str(uuid4())
    return make_response(jsonify({"message": "Logged in"}), 200)


@bp.route("/logout", methods=["GET"])
def logout():
    session["userName"] = None
    session["id"] = None
    return make_response(jsonify({}), 200)


@bp.route("/status", methods=["GET"])
def status():
    userName = auth.sessionGet("userName")
    if userName is None:
        return auth.unauthorized()
    flags = db.database.getUserFlags(userName)
    if flags is None:
        return auth.unauthorized()
    # HyperLogLog: counts distinct monthly users without storing their names
    clients.stats.pfadd(f"active:{datetime.now(UTC).strftime('%Y-%m')}", userName)
    return make_response(jsonify({"username": userName, **flags}), 200)
