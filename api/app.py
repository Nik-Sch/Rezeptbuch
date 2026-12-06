import hashlib
import hmac
import io
import json
import logging
import os
import re
import threading
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, OrderedDict, cast
from urllib.parse import urlsplit
from uuid import uuid4

import pymysql
import redis
from flask import (
    Flask,
    Response,
    abort,
    jsonify,
    make_response,
    request,
    send_file,
    send_from_directory,
    session,
)
from flask_compress import Compress
from flask_httpauth import HTTPBasicAuth
from flask_restful import Api, Resource, reqparse
from flask_session import Session
from passlib.hash import pbkdf2_sha256  # pyright: ignore[reportAttributeAccessIssue]
from PIL import Image
from pywebpush import webpush
from rich.console import Console
from rich.logging import RichHandler
from werkzeug.middleware.proxy_fix import ProxyFix

import migrations
from util import Database, isValidImageName

assert "FLASK_KEY" in os.environ, "Missing env variable FLASK_KEY"
assert "EXPRESS_SECRET" in os.environ, "Missing env variable EXPRESS_SECRET"
assert "PUSH_PUBLIC_KEY" in os.environ, "Missing env variable PUSH_PUBLIC_KEY"
assert "PUSH_PRIVATE_KEY" in os.environ, "Missing env variable PUSH_PRIVATE_KEY"

# Idle pooled connections are revalidated
REDIS_KWARGS: dict[str, Any] = {
    "socket_keepalive": True,
    "health_check_interval": 30,
}

app = Flask(__name__)
# client -> swag -> proxy (nginx) -> api: both append to X-Forwarded-For
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=2)
app.secret_key = bytes(os.environ["FLASK_KEY"], "utf-8").decode("unicode_escape")
app.config["SESSION_TYPE"] = "redis"
app.config["SESSION_REDIS"] = redis.Redis(host="redis", port=6379, db=2, **REDIS_KWARGS)
app.config["SESSION_COOKIE_SAMESITE"] = "Strict"
# plain-http dev access from other devices (browsers only exempt localhost from Secure)
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("INSECURE_SESSION_COOKIE") != "1"
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=365)
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 365 * 24 * 60 * 60
# largest request is an image upload; keep in sync with proxy/nginx.conf
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024


api = Api(app)
Compress(app)
auth = HTTPBasicAuth()
db = Database()
if os.environ.get("RUN_MIGRATIONS", "1") == "1":
    migrations.run(db.connect()[0])

Session(app)
redisNotificationsDB = redis.StrictRedis(host="redis", port=6379, db=0, **REDIS_KWARGS)
redisUniqueRecipeDB = redis.StrictRedis(host="redis", port=6379, db=1, **REDIS_KWARGS)
# exhaust this pool instead of the session pool
redisShoppingListDB = redis.StrictRedis(
    host="redis",
    port=6379,
    db=2,
    decode_responses=True,
    max_connections=256,
    **REDIS_KWARGS,
)
# login throttling and image uploaders
redisSecurityDB = redis.StrictRedis(
    host="redis", port=6379, db=3, decode_responses=True, **REDIS_KWARGS
)
# anonymous platform counters, one hash per month
redisStatsDB = redis.StrictRedis(
    host="redis", port=6379, db=4, decode_responses=True, **REDIS_KWARGS
)

# Shared shopping lists are referenced by a client-generated UUID. We match that
# format so a shared id can never collide with a private list (keyed by the bare
# username) or a flask-session key (prefixed "session:") in the same redis db.
SHOPPING_LIST_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)

checksumRequestParser = reqparse.RequestParser()
checksumRequestParser.add_argument(
    "checksum", type=int, required=False, help="No checksum provided", location="args"
)

logger = logging.getLogger("recipes.api")
logger.handlers = [RichHandler(logging.INFO, markup=True, console=Console(width=250))]
logger.setLevel(logging.INFO)


MAX_USERNAME_BYTES = 255  # user.user is varchar(255)
MAX_SHOPPING_LIST_ITEMS = 1000
MAX_SHOPPING_LIST_ITEM_BYTES = 4096

LOGIN_MAX_FAILURES = 10
LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60
# verified when the user doesn't exist, so response time doesn't reveal usernames
DUMMY_PASSWORD_HASH = pbkdf2_sha256.hash(str(uuid4()))


# redis hashes with per-field expiry (HEXPIRE, redis >= 7.4)
LOGIN_FAILURES_HASH = "loginFailures"
IMAGE_UPLOADERS_HASH = "imageUploaders"


@auth.verify_password
def verify_password(username: str, password: str):
    # per client ip: a per-username limit would let anyone lock out a user
    field = request.remote_addr or "unknown"
    failures = redisSecurityDB.hget(LOGIN_FAILURES_HASH, field)
    if failures is not None and int(cast(str, failures)) >= LOGIN_MAX_FAILURES:
        logger.warning("login throttled for %s", field)
        return False
    hash = db.getPasswordHash(username)
    valid = pbkdf2_sha256.verify(password, hash or DUMMY_PASSWORD_HASH)
    if hash is not None and valid:
        return True
    pipe = redisSecurityDB.pipeline()
    pipe.hincrby(LOGIN_FAILURES_HASH, field, 1)
    pipe.hexpire(LOGIN_FAILURES_HASH, LOGIN_FAILURE_WINDOW_SECONDS, field, nx=True)
    pipe.execute()
    return False


# remove the www-authenticate header to avoid browsers opening basic auth dialogs
@app.after_request
def remove_header(response):
    del response.headers["www-authenticate"]

    return response


@auth.error_handler
def unauthorized():
    session["userName"] = None
    session["id"] = None
    return make_response(jsonify({"message": "Unauthorized access"}), 401)


@app.errorhandler(redis.RedisError)
def handle_redis_error(error: redis.RedisError):
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("redis error")
    return make_response(jsonify({"error": "Service temporarily unavailable"}), 503)


@app.errorhandler(pymysql.Error)
def handle_db_error(error: pymysql.Error):
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("database error")
    return make_response(jsonify({"error": "Service temporarily unavailable"}), 503)


_flask_restful_error_router = api.error_router


def _error_router(original_handler: Any, e: Exception):
    # report pymysql and redis errors, others get the default 500 by flask
    if isinstance(e, (pymysql.Error, redis.RedisError)):
        return original_handler(e)
    return _flask_restful_error_router(original_handler, e)


api.error_router = _error_router


@app.route("/test-uptime", methods=["GET"])
@auth.login_required
def test_uptime():
    # login requires db connection, check if redis is also reachable
    redisShoppingListDB.ping()
    return "", 200


@app.route("/login", methods=["GET"])
@auth.login_required
def login():
    session["userName"] = auth.username()
    session["id"] = str(uuid4())
    return make_response(jsonify({"message": "Logged in"}), 200)


@app.route("/logout", methods=["GET"])
def logout():
    session["userName"] = None
    session["id"] = None
    return make_response(jsonify({}), 200)


def sessionGet(key: Literal["userName", "id"], default: Any = None):
    return session.get(key, default)  # type: ignore


@app.route("/status", methods=["GET"])
def status():
    userName = sessionGet("userName")
    if userName is None:
        return unauthorized()
    flags = db.getUserFlags(userName)
    if flags is None:
        return unauthorized()
    # HyperLogLog: counts distinct monthly users without storing their names
    redisStatsDB.pfadd(f"active:{datetime.now(UTC).strftime('%Y-%m')}", userName)
    return make_response(jsonify({"username": userName, **flags}), 200)


@app.route("/shoppingLists", methods=["GET", "POST", "DELETE"])
def listOfshoppingLists():
    user_name = sessionGet("userName")
    if user_name is None:
        return unauthorized()

    key = f"lists:{user_name}"
    if request.method == "GET":
        if redisShoppingListDB.llen(key) == 0:
            redisShoppingListDB.lpush(
                key, json.dumps({"id": user_name, "name": "Private"})
            )
        lists = cast(list, redisShoppingListDB.lrange(key, 0, -1))
        decoded = [json.loads(x) for x in lists]
        return jsonify(decoded)
    elif request.method == "POST":
        if request.json is None or "id" not in request.json:
            return make_response(jsonify({"error": "Expected 'id' key"}), 400)
        if "name" not in request.json:
            return make_response(jsonify({"error": "Expected 'name' key"}), 400)
        # make sure the list is unique
        redisShoppingListDB.lrem(key, 0, json.dumps(request.json))
        redisShoppingListDB.lpush(key, json.dumps(request.json))
    else:
        if request.json is None or "id" not in request.json:
            return make_response(jsonify({"error": "Expected 'id' key"}), 400)
        if "name" not in request.json:
            return make_response(jsonify({"error": "Expected 'name' key"}), 400)
        redisShoppingListDB.lrem(key, 0, json.dumps(request.json))
    return make_response("", 200)


SSE_KEEPALIVE_SECONDS = 15.0


def shoppinglist_stream(list_id: str):
    # pubsub holds a pool connection for the SSE lifetime; finally returns it
    # on client disconnect (GeneratorExit) or error, so the pool never leaks.
    pubsub = redisShoppingListDB.pubsub()
    try:
        data = redisShoppingListDB.hvals(list_id)
        data = [json.loads(x) for x in data]  # type: ignore
        yield "data: %s\n\n" % json.dumps(data)
        pubsub.subscribe(list_id)
        while True:
            # avoid listen because a generator parked in listen() keeps
            # a connection until a yield (potentially never).
            message = pubsub.get_message(timeout=SSE_KEEPALIVE_SECONDS)
            if message is None:
                yield ": keepalive\n\n"
                continue
            if message["type"] == "message":
                m = json.loads(message["data"])
                yield "data: %s\n\n" % m["data"]
    except redis.RedisError:
        # stream end triggers the browser EventSource to reconnect
        logger.exception("shopping list stream failed for %s", list_id)
    finally:
        try:
            pubsub.close()
        except redis.RedisError:
            pass


def verifyShoppingListJson(requestJson: Any | None):
    if not isinstance(requestJson, list):
        return make_response(jsonify({"error": "Expected an array"}), 400)
    if len(requestJson) > MAX_SHOPPING_LIST_ITEMS:
        return make_response(jsonify({"error": "Too many elements"}), 413)
    for item in requestJson:
        if not isinstance(item, dict):
            return make_response(
                jsonify({"error": "Each element must be an object"}), 400
            )
        if not isinstance(item.get("id"), str):
            return make_response(jsonify({"error": "Each element requires id"}), 400)
        if len(json.dumps(item)) > MAX_SHOPPING_LIST_ITEM_BYTES:
            return make_response(jsonify({"error": "Element too large"}), 413)
        if "text" not in item:
            return make_response(jsonify({"error": "Each element requires text"}), 400)
        if "checked" not in item:
            return make_response(
                jsonify({"error": "Each element requires checked"}), 400
            )
        if "position" not in item:
            return make_response(
                jsonify({"error": "Each element requires position"}), 400
            )
        if "addedTime" not in item:
            return make_response(
                jsonify({"error": "Each element requires addedTime"}), 400
            )
    return True


# zset in redisStatsDB: shopping list redis key -> unix time of its last change
LIST_UPDATED_KEY = "listUpdated"


def handleShoppingList(list_id: str):
    if request.method == "GET":
        resp = Response(shoppinglist_stream(list_id), mimetype="text/event-stream")
        resp.headers["X-Accel-Buffering"] = "No"
        resp.headers["Cache-Control"] = "no-transform"  # for npm dev
        return resp
    elif request.method == "POST" or request.method == "PUT":
        requestJson: Any = request.json
        verify = verifyShoppingListJson(requestJson)
        if verify is not True:
            return verify
        existing = set(cast(list, redisShoppingListDB.hkeys(list_id)))
        newIds = {item["id"] for item in requestJson} - existing
        if len(existing) + len(newIds) > MAX_SHOPPING_LIST_ITEMS:
            return make_response(jsonify({"error": "Shopping list is full"}), 413)
        for item in requestJson:
            redisShoppingListDB.hset(list_id, item["id"], json.dumps(item))
    elif request.method == "DELETE":
        requestJson: Any = request.json
        verify = verifyShoppingListJson(requestJson)
        if verify is not True:
            return verify
        for item in requestJson:
            redisShoppingListDB.hdel(list_id, item["id"])
    redisStatsDB.zadd(LIST_UPDATED_KEY, {list_id: int(datetime.now(UTC).timestamp())})
    data = redisShoppingListDB.hvals(list_id)
    data = [json.loads(x) for x in data]  # type: ignore
    toPublish = {}
    toPublish["data"] = json.dumps(data)
    redisShoppingListDB.publish(list_id, json.dumps(toPublish))
    return make_response("", 200)


@app.route("/shoppingList", methods=["GET", "POST", "PUT", "DELETE"])
def privateShoppingList():
    user_name = sessionGet("userName")
    if user_name is not None:
        return handleShoppingList(user_name)
    else:
        return unauthorized()


def resolveShoppingListKey(list_id: str) -> str | None:
    """Map a requested list id to its redis key, or None if access is denied.

    - The caller's own private list (key == bare username) is only served to the
      authenticated owner.
    - Shared lists are public-by-link but namespaced under "shared:" so a shared
      id can never address a private (bare-username) list or a flask-session key.
    """
    user_name = sessionGet("userName")
    if user_name is not None and list_id == user_name:
        return list_id
    if SHOPPING_LIST_ID_RE.fullmatch(list_id):
        return f"shared:{list_id}"
    return None


@app.route("/shoppingLists/<string:list_id>", methods=["GET", "POST", "PUT", "DELETE"])
def publicShoppingList(list_id: str):
    key = resolveShoppingListKey(list_id)
    if key is None:
        return unauthorized()
    return handleShoppingList(key)


@app.route("/webpush_public_key", methods=["GET"])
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
    groups = db.getUserGroups()
    authorGroup = groups.get(author)
    for sub in redisNotificationsDB.scan_iter():
        try:
            if sub.decode() == exclude:
                continue
            value = json.loads(redisNotificationsDB.get(sub))  # type: ignore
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
            redisNotificationsDB.delete(sub)


@app.route("/subscriptions/", methods=["POST"])
def addSubscription():
    userName = sessionGet("userName")
    if userName is None:
        return unauthorized()
    requestData = request.json
    if isValidPushSubscription(requestData):
        sessionId = sessionGet("id", -1)
        subscription = {}
        subscription["sub"] = requestData
        subscription["userName"] = userName
        redisNotificationsDB.set(sessionId, json.dumps(subscription))
        logger.info(f"subscribed, {sessionId=}")
        return make_response("", 200)
    return make_response(
        jsonify({"error": "no endpoint or keys in subscription or something else"}), 400
    )


UNIQUE_RECIPE_TTL_SECONDS = 60 * 60 * 24 * 30


@app.route("/uniqueRecipes/<string:uuid>", methods=["GET"])
def getUniqueRecipe(uuid: str):
    if not redisUniqueRecipeDB.exists(uuid):
        return make_response("", 404)
    return make_response(jsonify(json.loads(redisUniqueRecipeDB.get(uuid))), 200)  # type: ignore


@app.route("/uniqueRecipes", methods=["POST"])
def addUniqueRecipe():
    userName = sessionGet("userName")
    if userName is None:
        return unauthorized()
    requestData = request.json
    uuid = str(uuid4())
    redisUniqueRecipeDB.set(uuid, json.dumps(requestData))
    redisUniqueRecipeDB.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS)
    return make_response(jsonify({"createdId": uuid}), 200)


STATS_FIELDS = {
    "os": ("ios", "android", "windows", "macos", "linux"),
    "layout": ("mobile", "desktop"),
    "mode": ("pwa", "browser"),
}


@app.route("/stats/visit", methods=["POST"])
def addVisit():
    if sessionGet("userName") is None:
        return unauthorized()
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
    redisStatsDB.hincrby(f"stats:{month}", field, 1)
    return make_response("", 204)


# new users register into this group (util.addUser)
PENDING_GROUP_ID = 0


def requireAdmin() -> Response | None:
    """The error response unless the session user is an admin."""
    userName = sessionGet("userName")
    if userName is None:
        return unauthorized()
    if not db.isAdmin(userName):
        return make_response(jsonify({"message": "Admins only"}), 403)
    return None


@app.route("/admin/stats", methods=["GET"])
def adminStats():
    if (denied := requireAdmin()) is not None:
        return denied
    visits = {
        key.removeprefix("stats:"): {
            field: int(count)
            for field, count in cast(dict, redisStatsDB.hgetall(key)).items()
        }
        for key in sorted(cast(Iterable[str], redisStatsDB.scan_iter("stats:*")))
    }
    activeUsers = {
        key.removeprefix("active:"): cast(int, redisStatsDB.pfcount(key))
        for key in sorted(cast(Iterable[str], redisStatsDB.scan_iter("active:*")))
    }
    return make_response(
        jsonify(
            {
                "visits": visits,
                "activeUsers": activeUsers,
                "recipes": db.recipesPerMonth(),
            }
        ),
        200,
    )


@app.route("/admin/users", methods=["GET"])
def adminUsers():
    if (denied := requireAdmin()) is not None:
        return denied
    return make_response(jsonify(db.adminListUsers()), 200)


@app.route("/admin/users/<int:userId>", methods=["PATCH"])
def adminUpdateUser(userId: int):
    if (denied := requireAdmin()) is not None:
        return denied
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return make_response(jsonify({"message": "expected a json object"}), 400)
    data = cast(dict[str, Any], data)
    groupId = data.get("groupId")
    readOnly = data.get("readOnly")
    # bool is an int subclass; a group id must be a real int
    if groupId is not None and (
        type(groupId) is not int or not db.groupExists(groupId)
    ):
        return make_response(jsonify({"message": "unknown group"}), 400)
    if readOnly is not None and not isinstance(readOnly, bool):
        return make_response(jsonify({"message": "readOnly must be a bool"}), 400)
    if not db.adminUpdateUser(userId, groupId, readOnly):
        return make_response(jsonify({"message": "unknown user"}), 404)
    return make_response("", 204)


@app.route("/admin/users/<int:userId>/password", methods=["PUT"])
def adminSetPassword(userId: int):
    if (denied := requireAdmin()) is not None:
        return denied
    data = request.get_json(silent=True)
    password = data.get("password") if isinstance(data, dict) else None
    if not isinstance(password, str) or len(password) < 8:
        return make_response(
            jsonify({"message": "The password is too short (8 chars minimum)."}), 400
        )
    if not db.adminSetPassword(userId, password):
        return make_response(jsonify({"message": "unknown user"}), 404)
    return make_response("", 204)


@app.route("/admin/groups", methods=["GET", "POST"])
def adminGroups():
    if (denied := requireAdmin()) is not None:
        return denied
    if request.method == "GET":
        return make_response(jsonify(db.adminListGroups()), 200)
    data = request.get_json(silent=True)
    name = data.get("name") if isinstance(data, dict) else None
    if not isinstance(name, str) or not name.strip():
        return make_response(jsonify({"message": "expected a name"}), 400)
    return make_response(jsonify({"id": db.adminAddGroup(name.strip())}), 201)


@app.route("/admin/groups/<int:groupId>", methods=["DELETE"])
def adminDeleteGroup(groupId: int):
    if (denied := requireAdmin()) is not None:
        return denied
    if groupId == PENDING_GROUP_ID:
        return make_response(jsonify({"message": "new users join this group"}), 400)
    group = next((g for g in db.adminListGroups() if g["id"] == groupId), None)
    if group is None:
        return make_response(jsonify({"message": "unknown group"}), 404)
    if group["userCount"] > 0:
        return make_response(jsonify({"message": "the group still has users"}), 409)
    db.adminDeleteGroup(groupId)
    return make_response("", 204)


@app.route("/admin/users/<int:userId>", methods=["DELETE"])
def adminDeleteUser(userId: int):
    if (denied := requireAdmin()) is not None:
        return denied
    user = db.adminGetUser(userId)
    if user is None:
        return make_response(jsonify({"message": "unknown user"}), 404)
    if user["isAdmin"]:
        return make_response(jsonify({"message": "admins cannot be deleted"}), 400)
    # recipes, comments and categories reference the user (categories are shared
    # by the group), so only users without any of them can go
    if user["recipeCount"] + user["commentCount"] + user["categoryCount"] > 0:
        return make_response(jsonify({"message": "the user still owns content"}), 409)
    db.adminDeleteUser(userId)
    deleteUserRedisData(user["user"])
    return make_response("", 204)


def deleteUserRedisData(userName: str):
    """Sessions (so a re-registered name can't inherit them), lists and pushes."""
    sessions = cast(redis.Redis, app.config["SESSION_REDIS"])
    serializer = app.session_interface.serializer  # type: ignore[attr-defined]
    for key in cast(Iterable[bytes], sessions.scan_iter("session:*")):
        raw = sessions.get(key)
        try:
            data = serializer.decode(raw) if raw is not None else {}
        except Exception:
            continue
        if data.get("userName") == userName:
            sessions.delete(key)
    redisShoppingListDB.delete(f"lists:{userName}", userName)
    redisStatsDB.zrem(LIST_UPDATED_KEY, userName)
    for key in cast(Iterable[bytes], redisNotificationsDB.scan_iter()):
        raw = redisNotificationsDB.get(key)
        if raw is not None and json.loads(cast(bytes, raw)).get("userName") == userName:
            redisNotificationsDB.delete(key)


def sharedListSubscribers() -> dict[str, list[dict[str, str]]]:
    """Shared list id -> [{user, name}] of everyone subscribed to it."""
    subscribers: dict[str, list[dict[str, str]]] = {}
    for key in cast(Iterable[str], redisShoppingListDB.scan_iter("lists:*")):
        user = key.removeprefix("lists:")
        for raw in cast(list[str], redisShoppingListDB.lrange(key, 0, -1)):
            entry = json.loads(raw)
            list_id = entry.get("id")
            # skips the private list and malformed entries
            if isinstance(list_id, str) and SHOPPING_LIST_ID_RE.fullmatch(list_id):
                subscribers.setdefault(list_id, []).append(
                    {"user": user, "name": entry.get("name")}
                )
    return subscribers


@app.route("/admin/shoppingLists", methods=["GET"])
def adminShoppingLists():
    if (denied := requireAdmin()) is not None:
        return denied
    subscribers = sharedListSubscribers()
    ids = {
        key.removeprefix("shared:")
        for key in cast(Iterable[str], redisShoppingListDB.scan_iter("shared:*"))
    } | subscribers.keys()
    lists = []
    for list_id in sorted(ids):
        updated = redisStatsDB.zscore(LIST_UPDATED_KEY, f"shared:{list_id}")
        lists.append(
            {
                "id": list_id,
                "itemCount": redisShoppingListDB.hlen(f"shared:{list_id}"),
                "lastUpdated": None if updated is None else int(cast(float, updated)),
                "subscribers": subscribers.get(list_id, []),
            }
        )
    return make_response(jsonify(lists), 200)


@app.route("/admin/shoppingLists/<string:list_id>", methods=["DELETE"])
def adminDeleteShoppingList(list_id: str):
    if (denied := requireAdmin()) is not None:
        return denied
    if not SHOPPING_LIST_ID_RE.fullmatch(list_id):
        return make_response(jsonify({"message": "not a shared list id"}), 400)
    for key in cast(Iterable[str], redisShoppingListDB.scan_iter("lists:*")):
        for raw in cast(list[str], redisShoppingListDB.lrange(key, 0, -1)):
            if json.loads(raw).get("id") == list_id:
                redisShoppingListDB.lrem(key, 0, raw)
    redisShoppingListDB.delete(f"shared:{list_id}")
    redisStatsDB.zrem(LIST_UPDATED_KEY, f"shared:{list_id}")
    return make_response("", 204)


@app.route("/admin/uniqueRecipes", methods=["GET"])
def adminUniqueRecipes():
    if (denied := requireAdmin()) is not None:
        return denied
    recipes = []
    for key in cast(Iterable[bytes], redisUniqueRecipeDB.scan_iter()):
        raw = redisUniqueRecipeDB.get(key)
        if raw is None:  # expired since the scan
            continue
        recipe = json.loads(cast(bytes, raw))
        recipes.append(
            {
                "id": key.decode(),
                "title": recipe.get("title") if isinstance(recipe, dict) else None,
                "expiresIn": cast(int, redisUniqueRecipeDB.ttl(key)),
            }
        )
    recipes.sort(key=lambda r: r["expiresIn"], reverse=True)
    return make_response(jsonify(recipes), 200)


@app.route("/admin/uniqueRecipes/<string:uuid>/extend", methods=["POST"])
def adminExtendUniqueRecipe(uuid: str):
    """Resets the link's expiry to the full lifetime of a new link."""
    if (denied := requireAdmin()) is not None:
        return denied
    if not redisUniqueRecipeDB.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS):
        return make_response(jsonify({"message": "unknown link"}), 404)
    return make_response(jsonify({"expiresIn": UNIQUE_RECIPE_TTL_SECONDS}), 200)


class UserListAPI(Resource):
    def get(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        args = checksumRequestParser.parse_args()
        return db.getUsers(userName, args["checksum"])

    def post(self):
        reqParser = reqparse.RequestParser()
        reqParser.add_argument(
            "username",
            type=str,
            required=True,
            help="No username provided",
            location="json",
        )
        reqParser.add_argument(
            "password",
            type=str,
            required=True,
            help="No password provided",
            location="json",
        )
        args = reqParser.parse_args()
        username: str = args["username"]
        if len(username) < 3:
            return make_response(
                jsonify({"message": "The username is too short (3 chars minimum)."}),
                400,
            )
        if len(username.encode()) > MAX_USERNAME_BYTES:
            return make_response(
                jsonify({"message": "The username is too long."}),
                400,
            )
        # ':' would let a username address other redis keys (session:, shared:, ...)
        if (
            username != username.strip()
            or ":" in username
            or not username.isprintable()
        ):
            return make_response(
                jsonify(
                    {
                        "message": "The username must not contain ':', control "
                        "characters or leading/trailing spaces."
                    }
                ),
                400,
            )
        if len(args["password"]) < 8:
            return make_response(
                jsonify({"message": "The password is too short (8 chars minimum)."}),
                400,
            )
        if db.addUser(username, args["password"]):
            return make_response(jsonify({}), 200)
        else:
            return make_response(
                jsonify({"message": "The username already exists, try another one."}),
                409,
            )


class CommentListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "text", type=str, required=True, help="No text provided", location="json"
        )
        self.reqparse.add_argument(
            "recipeId",
            type=int,
            required=True,
            help="No recipe provided",
            location="json",
        )

    def get(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        args = checksumRequestParser.parse_args()
        return db.getComments(userName, args["checksum"])

    def post(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        try:
            return db.addComment(userName, args["text"], args["recipeId"])
        except Exception as e:
            return make_response(jsonify({"error": str(e)}), 500)


class CommentAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "text", type=str, required=True, help="No text provided", location="json"
        )

    def get(self, commentId: int):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        result = db.getComment(userName, commentId)
        if result is not None:
            return result
        return make_response(jsonify({"error": "Not found"}), 404)
        return

    def put(self, commentId: int):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        if db.updateComment(userName, commentId, args["text"]):
            return make_response("", 200)
        else:
            return make_response(jsonify({"error": "No comment updated"}), 404)

    def delete(self, commentId: int):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        result = db.deleteComment(userName, commentId)
        if result == 0:
            return make_response("", 404)
        return make_response("", 204)


class RecipeListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "title", type=str, required=True, help="No title provided", location="json"
        )
        self.reqparse.add_argument(
            "categoryId",
            type=int,
            required=True,
            help="No category provided",
            location="json",
        )
        self.reqparse.add_argument(
            "ingredients",
            type=str,
            required=True,
            help="No ingredients provided",
            location="json",
        )
        self.reqparse.add_argument(
            "description",
            type=str,
            required=True,
            help="No description provided",
            location="json",
        )
        self.reqparse.add_argument(
            "images", type=str, action="append", required=False, location="json"
        )
        super(RecipeListAPI, self).__init__()

    def get(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        args = checksumRequestParser.parse_args()
        return db.getRecipes(userName, args["checksum"])

    def post(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        images = parseImages(args["images"] or [])
        if images is None:
            return make_response(jsonify({"error": "Invalid images"}), 400)
        result = db.insertRecipe(
            userName,
            args["title"],
            args["categoryId"],
            args["ingredients"],
            args["description"],
            images,
        )
        if result is not None:
            t = threading.Thread(
                target=notifyNewRecipe,
                kwargs={
                    "recipe": result,
                    "exclude": sessionGet("id", -1),
                    "author": userName,
                },
            )
            t.start()
            return result
        return make_response(
            jsonify({"error": "The recipe has not been inserted"}), 500
        )


class RecipeAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "title", type=str, required=True, help="No title provided", location="json"
        )
        self.reqparse.add_argument(
            "categoryId",
            type=int,
            required=True,
            help="No category provided",
            location="json",
        )
        self.reqparse.add_argument(
            "ingredients",
            type=str,
            required=True,
            help="No ingredients provided",
            location="json",
        )
        self.reqparse.add_argument(
            "description",
            type=str,
            required=True,
            help="No description provided",
            location="json",
        )
        self.reqparse.add_argument(
            "images", type=str, action="append", required=False, location="json"
        )

        super(RecipeAPI, self).__init__()

    # only for express to load the preview
    def get(self, recipeId: int):
        if "express-secret" in request.headers and hmac.compare_digest(
            request.headers["express-secret"].encode(),
            os.environ["EXPRESS_SECRET"].encode(),
        ):
            result = db.getRecipe(recipeId)
            if result is not None:
                return result
            return make_response(jsonify({"error": "Not found"}), 404)
        return unauthorized()

    def put(self, recipeId: int):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        # absent (e.g. a client from before multiple images) keeps the stored ones
        images = None
        if "images" in (request.get_json(silent=True) or {}):
            images = parseImages(args["images"] or [])
            if images is None:
                return make_response(jsonify({"error": "Invalid images"}), 400)
        previous = db.getRecipeImages(userName, recipeId)
        result = db.updateRecipe(
            recipeId,
            userName,
            args["title"],
            args["categoryId"],
            args["ingredients"],
            args["description"],
            images,
        )
        if result:
            if images is not None:
                deleteUnusedImages(userName, set(previous) - set(images))
            return make_response("", 200)
        else:
            return make_response(jsonify({"error": "No recipe updated"}), 404)

    def delete(self, recipeId: int):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        images = db.getRecipeImages(userName, recipeId)
        result = db.deleteRecipe(userName, recipeId)
        if result == 0:
            return make_response("", 404)
        deleteUnusedImages(userName, images)
        return make_response("", 204)


class CategoryListAPI(Resource):
    def __init__(self):
        self.reqparse = reqparse.RequestParser()
        self.reqparse.add_argument(
            "name", type=str, required=True, help="No title provided", location="json"
        )
        super(CategoryListAPI, self).__init__()

    def get(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        args = checksumRequestParser.parse_args()
        return db.getCategories(userName, args["checksum"])

    def post(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        args = self.reqparse.parse_args()
        result = db.insertCategory(userName, args["name"])
        if result is not None:
            return result
        return make_response(jsonify({"error": "an error occurred"}), 501)


# images
IMAGE_FOLDER = "../images/"
IMAGE_UPLOADER_TTL_SECONDS = 7 * 24 * 60 * 60

# guard against decompression-bomb images (PIL raises DecompressionBombError above)
Image.MAX_IMAGE_PIXELS = 64_000_000

MAX_RECIPE_IMAGES = 10


def parseImages(images: list[str]) -> list[str] | None:
    """Deduplicated image names (first = main), None if invalid."""
    unique = list(dict.fromkeys(images))
    if len(unique) > MAX_RECIPE_IMAGES or not all(map(isValidImageName, unique)):
        return None
    return unique


def isUnusedImage(userName: str, name: str) -> bool:
    """No recipe references the image, and no one else uploaded it recently."""
    # names are content hashes, so several recipes and uploads may share one file
    ownRefs, otherRefs = db.getImageReferences(userName, name)
    uploader = redisSecurityDB.hget(IMAGE_UPLOADERS_HASH, name)
    return ownRefs == 0 and otherRefs == 0 and uploader in (None, userName)


def deleteImageFile(name: str):
    try:
        os.remove(IMAGE_FOLDER + name)
    except FileNotFoundError:
        pass
    redisSecurityDB.hdel(IMAGE_UPLOADERS_HASH, name)


def deleteUnusedImages(userName: str, names: Iterable[str]):
    for name in names:
        if isValidImageName(name) and isUnusedImage(userName, name):
            deleteImageFile(name)


class ImageListAPI(Resource):
    def post(self):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        if "image" not in request.files:
            return make_response(jsonify({"error": "No image"}), 400)
        file = request.files["image"]
        if file:
            try:
                hash = hashlib.sha256()
                fb = file.read(65536)
                while len(fb) > 0:
                    hash.update(fb)
                    fb = file.read(65536)
                name = hash.hexdigest() + ".jpg"
                jpg = Image.open(file.stream).convert("RGB")
                logger.info(jpg)
                try:
                    jpg.save(IMAGE_FOLDER + name, exif=jpg.getexif())
                except (ValueError, OSError) as e:
                    logger.error(e)
                    jpg.save(IMAGE_FOLDER + name)
                # lets the uploader delete it before it is saved in a recipe
                pipe = redisSecurityDB.pipeline()
                pipe.hset(IMAGE_UPLOADERS_HASH, name, userName)
                pipe.hexpire(IMAGE_UPLOADERS_HASH, IMAGE_UPLOADER_TTL_SECONDS, name)
                pipe.execute()
                response = jsonify({"name": name})
                response.status_code = 201
                response.autocorrect_location_header = False
                return response
            except (IOError, Image.DecompressionBombError) as e:
                logger.error(e)
                return make_response(jsonify({"error": "File isn't an image"}), 400)


class ImageAPI(Resource):
    def get(self, name: str):
        # the image directory is the backup repo (backup.sql, .git, ...)
        if not isValidImageName(name):
            abort(404)
        try:
            w = int(request.args["w"])  # type: ignore
            h = int(request.args["h"])  # type: ignore
        except KeyError, ValueError:
            return send_from_directory(IMAGE_FOLDER, name)

        try:
            im = Image.open(IMAGE_FOLDER + name)
            im.thumbnail((w, h))
            output = io.BytesIO()
            try:
                im.save(output, format="JPEG", exif=im.getexif())
            except (ValueError, OSError) as e:
                logger.error(e)
                im.save(output, format="JPEG")
            output.seek(0)
            return send_file(output, download_name="img.jpg", mimetype="image/jpeg")
        except IOError, Image.DecompressionBombError:
            abort(404)

    def delete(self, name: str):
        userName = sessionGet("userName")
        if userName is None:
            return unauthorized()
        if not db.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        if not isValidImageName(name) or not os.path.exists(IMAGE_FOLDER + name):
            return make_response("", 404)
        if not isUnusedImage(userName, name):
            return make_response(jsonify({"error": "image in use"}), 403)
        deleteImageFile(name)
        return make_response("", 204)


api.add_resource(UserListAPI, "/users", endpoint="users")
api.add_resource(RecipeListAPI, "/recipes", endpoint="recipes")
api.add_resource(RecipeAPI, "/recipes/<int:recipeId>", endpoint="recipe")
api.add_resource(CommentListAPI, "/comments", endpoint="comments")
api.add_resource(CommentAPI, "/comments/<int:commentId>", endpoint="comment")
api.add_resource(CategoryListAPI, "/categories", endpoint="categories")
api.add_resource(ImageListAPI, "/images", endpoint="images")
api.add_resource(ImageAPI, "/images/<string:name>", endpoint="image")

if __name__ == "__main__":
    app.run(debug=True, port=80, host="0.0.0.0")
