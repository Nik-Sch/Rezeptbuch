import json
import os
from typing import Any, OrderedDict
from urllib.parse import urlsplit

from flask import Blueprint, jsonify, make_response, request
from pywebpush import webpush

from rezeptbuch import auth, db
from rezeptbuch.log import getLogger
from rezeptbuch.stores import clients

logger = getLogger("recipes.push")

bp = Blueprint("push", __name__)


@bp.route("/webpush_public_key", methods=["GET"])
def get_push_public_key():
    return make_response(jsonify({"public_key": os.environ["PUSH_PUBLIC_KEY"]}), 200)


# The api POSTs to subscription endpoints, so only the browsers' push services
# are allowed (otherwise a subscription could target internal hosts).
PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_SERVICE_HOST_SUFFIXES = (".notify.windows.com", ".push.apple.com")


def isValidPushSubscription(sub: Any) -> bool:
    if not isinstance(sub, dict):
        return False
    keys = sub.get("keys")
    if not isinstance(keys, dict) or not all(
        isinstance(keys.get(k), str) for k in ("p256dh", "auth")
    ):
        return False
    endpoint = sub.get("endpoint")
    if not isinstance(endpoint, str):
        return False
    try:
        url = urlsplit(endpoint)
        port = url.port
    except ValueError:
        return False
    host = url.hostname or ""
    return (
        url.scheme == "https"
        and port is None
        and url.username is None
        and (host in PUSH_SERVICE_HOSTS or host.endswith(PUSH_SERVICE_HOST_SUFFIXES))
    )


def notifyNewRecipe(recipe: OrderedDict[str, Any], exclude: int, author: str):
    logger.info(f"sending notifications, but not to {exclude=}")
    groups = db.database.getUserGroups()
    authorGroup = groups.get(author)
    for sub in clients.notifications.scan_iter():
        try:
            if sub.decode() == exclude:
                continue
            value = json.loads(clients.notifications.get(sub))  # type: ignore
            # only notify subscribers in the same group as the recipe's author
            if groups.get(value.get("userName")) != authorGroup:
                continue
            if not isValidPushSubscription(value["sub"]):
                raise ValueError("push endpoint not allowed")
            webpush(
                subscription_info=value["sub"],
                data=json.dumps(recipe),
                vapid_private_key=os.environ["PUSH_PRIVATE_KEY"],
                vapid_claims={"sub": "mailto:mail@niklas-schelten.de"},
            )
            logger.info(f"sent to {sub=}")
        except Exception as e:
            logger.info(f"removing {sub=} because of {e=}")
            clients.notifications.delete(sub)


@bp.route("/subscriptions/", methods=["POST"])
def addSubscription():
    userName = auth.sessionGet("userName")
    if userName is None:
        return auth.unauthorized()
    requestData = request.json
    if isValidPushSubscription(requestData):
        sessionId = auth.sessionGet("id", -1)
        subscription = {}
        subscription["sub"] = requestData
        subscription["userName"] = userName
        clients.notifications.set(sessionId, json.dumps(subscription))
        logger.info(f"subscribed, {sessionId=}")
        return make_response("", 200)
    return make_response(
        jsonify({"error": "no endpoint or keys in subscription or something else"}), 400
    )
