from datetime import UTC, datetime
from typing import Any, cast

from flask import Blueprint, jsonify, make_response, request

from rezeptbuch import auth
from rezeptbuch.stores import clients

bp = Blueprint("stats", __name__)

STATS_FIELDS = {
    "os": ("ios", "android", "windows", "macos", "linux"),
    "layout": ("mobile", "desktop"),
    "mode": ("pwa", "browser"),
}


@bp.route("/stats/visit", methods=["POST"])
def addVisit():
    if auth.sessionGet("userName") is None:
        return auth.unauthorized()
    # sendBeacon posts text/plain, so parse regardless of content type
    data = request.get_json(force=True, silent=True)
    if not isinstance(data, dict):
        return make_response(jsonify({"message": "expected a json object"}), 400)
    data = cast(dict[str, Any], data)
    values = [data.get(key) for key in STATS_FIELDS]
    field = "|".join(
        value if isinstance(value, str) and value in allowed else "other"
        for value, allowed in zip(values, STATS_FIELDS.values(), strict=True)
    )
    month = datetime.now(UTC).strftime("%Y-%m")
    clients.stats.hincrby(f"stats:{month}", field, 1)
    return make_response("", 204)
