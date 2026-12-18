from datetime import UTC, datetime

from flask import Blueprint, request
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, clients, validation
from rezeptbuch.payloads import Visit

bp = Blueprint("stats", __name__)


@bp.post("/stats/visit")
def addVisit() -> ResponseReturnValue:
    # session only: every page load sends one, so it doesn't query MySQL
    if auth.sessionGet("userName") is None:
        return auth.unauthorized()
    # sendBeacon posts text/plain
    visit = validation.body(Visit, force=True)
    # the proxy serves the beta UI on beta.* hosts
    channel = "beta" if request.host.startswith("beta.") else "main"
    month = datetime.now(UTC).strftime("%Y-%m")
    clients.stats.hincrby(
        f"stats:{month}", f"{visit.os}|{visit.layout}|{visit.mode}|{channel}", 1
    )
    return "", 204
