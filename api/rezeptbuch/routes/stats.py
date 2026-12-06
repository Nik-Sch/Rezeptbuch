from flask import Blueprint, Response

from rezeptbuch import auth, validation
from rezeptbuch.payloads import Visit
from rezeptbuch.responses import empty
from rezeptbuch.stores import stats

bp = Blueprint("stats", __name__)


@bp.post("/stats/visit")
def addVisit() -> Response:
    # session only: every page load sends one, so it doesn't query MySQL
    if auth.sessionGet("userName") is None:
        return auth.unauthorized()
    # sendBeacon posts text/plain
    visit = validation.body(Visit, force=True)
    stats.countVisit(visit.field())
    return empty(204)
