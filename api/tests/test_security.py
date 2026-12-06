import json
from unittest.mock import MagicMock

import pymysql
import pytest
from passlib.hash import pbkdf2_sha256  # pyright: ignore[reportAttributeAccessIssue]

import app
from rezeptbuch import auth, config, images
from rezeptbuch import db as dbPackage
from rezeptbuch.db import mysql
from rezeptbuch.routes import push
from rezeptbuch.stores import clients

SHARED_LIST = "/shoppingLists/123e4567-e89b-12d3-a456-426614174000"
IMAGE = "a" * 64 + ".jpg"


@pytest.fixture
def client():
    return app.app.test_client()


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    fake.hasWriteAccess.return_value = True
    monkeypatch.setattr(dbPackage, "database", fake)
    return fake


@pytest.fixture
def security(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    fake.hget.return_value = None
    monkeypatch.setattr(clients, "security", fake)
    return fake


def login_as(monkeypatch: pytest.MonkeyPatch, user: str | None):
    monkeypatch.setattr(
        auth,
        "sessionGet",
        lambda key, default=None: user if key == "userName" else default,
    )


@pytest.mark.parametrize(
    ("name", "valid"),
    [
        (IMAGE, True),
        ("legacy_Name-1.JPEG", True),
        ("backup.sql", False),
        (".git", False),
        ("..", False),
        ("x.jpg.sql", False),
        ("../x.jpg", False),
        ("", False),
    ],
)
def test_image_name(name: str, valid: bool):
    assert images.isValidImageName(name) is valid


def test_get_image_rejects_non_jpg(client):
    assert client.get("/images/backup.sql").status_code == 404


def _sub(endpoint: str):
    return {"endpoint": endpoint, "keys": {"p256dh": "k", "auth": "a"}}


@pytest.mark.parametrize(
    ("endpoint", "valid"),
    [
        ("https://fcm.googleapis.com/fcm/send/abc", True),
        ("https://updates.push.services.mozilla.com/wpush/v2/abc", True),
        ("https://web.push.apple.com/abc", True),
        ("https://wns2-par02p.notify.windows.com/w/?token=abc", True),
        ("http://fcm.googleapis.com/fcm/send/abc", False),
        ("https://fcm.googleapis.com:8443/abc", False),
        ("https://user@fcm.googleapis.com/abc", False),
        ("https://fcm.googleapis.com.evil.example/abc", False),
        ("https://169.254.169.254/latest", False),
        ("http://redis:6379/", False),
        ("https://evilnotify.windows.com/abc", False),
    ],
)
def test_push_endpoint_allowlist(endpoint: str, valid: bool):
    assert push.isValidPushSubscription(_sub(endpoint)) is valid


def test_push_subscription_requires_keys():
    assert not push.isValidPushSubscription(
        {"endpoint": "https://fcm.googleapis.com/x"}
    )
    assert not push.isValidPushSubscription("https://fcm.googleapis.com/x")


# as forwarded by swag and the proxy nginx; the first entry is client-supplied
FORWARDED_FOR = "6.6.6.6, 203.0.113.5, 172.18.0.2"


def test_client_ip_from_proxy_chain(client, monkeypatch: pytest.MonkeyPatch):
    seen = {}

    def inner(environ, start_response):
        seen["ip"] = environ["REMOTE_ADDR"]
        start_response("200 OK", [])
        return [b""]

    monkeypatch.setattr(app.app.wsgi_app, "app", inner)
    client.get("/login", headers={"X-Forwarded-For": FORWARDED_FOR})
    assert seen["ip"] == "203.0.113.5"


def test_login_throttled_after_max_failures(db, security):
    db.getPasswordHash.return_value = pbkdf2_sha256.hash("correct horse")
    security.hget.return_value = str(config.LOGIN_MAX_FAILURES)
    with app.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.5"}):
        assert auth.verify_password("alice", "correct horse") is False
    security.hget.assert_called_once_with("loginFailures", "203.0.113.5")
    db.getPasswordHash.assert_not_called()


def test_login_failure_is_counted_per_ip(db, security):
    db.getPasswordHash.return_value = pbkdf2_sha256.hash("correct horse")
    pipe = security.pipeline.return_value
    with app.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.5"}):
        assert auth.verify_password("alice", "wrong") is False
        assert auth.verify_password("alice", "correct horse") is True
    pipe.hincrby.assert_called_once_with("loginFailures", "203.0.113.5", 1)
    pipe.hexpire.assert_called_once_with(
        "loginFailures", config.LOGIN_FAILURE_WINDOW_SECONDS, "203.0.113.5", nx=True
    )


def test_unknown_user_still_hashes(db, security, monkeypatch: pytest.MonkeyPatch):
    db.getPasswordHash.return_value = None
    verify = MagicMock(return_value=True)
    monkeypatch.setattr(auth.pbkdf2_sha256, "verify", verify)
    with app.app.test_request_context():
        assert auth.verify_password("nobody", "x") is False
    verify.assert_called_once_with("x", auth.DUMMY_PASSWORD_HASH)


@pytest.mark.parametrize(
    "username",
    ["a" * 256, "ä" * 128, "evil:name", "session:abc", " alice", "alice ", "al\nice"],
)
def test_register_rejects_bad_usernames(client, db, username: str):
    res = client.post("/users", json={"username": username, "password": "12345678"})
    assert res.status_code == 400
    db.addUser.assert_not_called()


def test_register_accepts_normal_username(client, db):
    db.addUser.return_value = True
    res = client.post(
        "/users", json={"username": "Jöns Müller", "password": "12345678"}
    )
    assert res.status_code == 200


def test_register_existing_username_conflicts(client, db):
    db.addUser.return_value = False
    res = client.post("/users", json={"username": "alice", "password": "12345678"})
    assert res.status_code == 409


def _insert_raises(monkeypatch: pytest.MonkeyPatch, error: Exception):
    conn = MagicMock()
    conn.cursor.return_value.execute.side_effect = error
    monkeypatch.setattr(mysql.Database, "connect", lambda self: (conn, -1, -1))


def test_add_user_duplicate_returns_false(monkeypatch):
    _insert_raises(monkeypatch, pymysql.IntegrityError(1062, "Duplicate entry"))
    assert mysql.Database().addUser("alice", "12345678") is False


def test_add_user_other_integrity_error_raises(monkeypatch):
    _insert_raises(monkeypatch, pymysql.IntegrityError(1452, "foreign key"))
    with pytest.raises(pymysql.IntegrityError):
        mysql.Database().addUser("alice", "12345678")


@pytest.fixture
def image_file(tmp_path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(images, "IMAGE_FOLDER", f"{tmp_path}/")
    path = tmp_path / IMAGE
    path.write_bytes(b"jpg")
    return path


@pytest.mark.parametrize(
    ("refs", "uploader", "deleted"),
    [
        ((0, 0), "alice", True),  # uploaded, not saved in a recipe yet
        ((0, 0), None, True),  # unreferenced, upload record expired
        ((0, 0), "bob", False),  # bob may be about to save it
        ((1, 0), "alice", False),  # still used by own recipe
        ((0, 1), None, False),  # someone else's recipe
    ],
)
def test_delete_image_requires_ownership(
    client, db, security, image_file, monkeypatch, refs, uploader, deleted
):
    login_as(monkeypatch, "alice")
    db.getImageReferences.return_value = refs
    security.hget.return_value = uploader
    res = client.delete(f"/images/{IMAGE}")
    assert (res.status_code == 204) is deleted
    assert image_file.exists() is not deleted


def test_delete_image_requires_write_access(client, db, image_file, monkeypatch):
    login_as(monkeypatch, "alice")
    db.hasWriteAccess.return_value = False
    assert client.delete(f"/images/{IMAGE}").status_code == 403
    assert image_file.exists()


def _recipe(**extra):
    return {
        "title": "t",
        "categoryId": 1,
        "ingredients": "[]",
        "description": "d",
    } | extra


@pytest.mark.parametrize(
    "images",
    [
        [IMAGE, "../app/app.py"],
        ["x.jpg"] * 2 + [f"{i}.jpg" for i in range(config.MAX_RECIPE_IMAGES)],
        [{"name": IMAGE}],
    ],
)
def test_recipe_rejects_invalid_images(client, db, monkeypatch, images):
    login_as(monkeypatch, "alice")
    recipe = _recipe(images=images)
    assert client.put("/recipes/1", json=recipe).status_code == 400
    assert client.post("/recipes", json=recipe).status_code == 400
    db.updateRecipe.assert_not_called()
    db.insertRecipe.assert_not_called()


def test_recipe_dedupes_images(client, db, monkeypatch):
    login_as(monkeypatch, "alice")
    db.insertRecipe.return_value = {}
    monkeypatch.setattr(push, "notifyNewRecipe", lambda **_: None)
    other = "b" * 64 + ".jpg"
    client.post("/recipes", json=_recipe(images=[IMAGE, other, IMAGE]))
    assert db.insertRecipe.call_args.args[-1] == [IMAGE, other]


def test_update_without_images_keeps_them(
    client, db, security, image_file, monkeypatch
):
    login_as(monkeypatch, "alice")
    db.getRecipeImages.return_value = [IMAGE]
    db.getImageReferences.return_value = (0, 0)
    assert client.put("/recipes/1", json=_recipe()).status_code == 200
    assert db.updateRecipe.call_args.args[-1] is None
    assert image_file.exists()


def test_update_deletes_removed_images(client, db, security, image_file, monkeypatch):
    login_as(monkeypatch, "alice")
    kept = "b" * 64 + ".jpg"
    db.getRecipeImages.return_value = [IMAGE, kept]
    db.getImageReferences.return_value = (0, 0)
    assert client.put("/recipes/1", json=_recipe(images=[kept])).status_code == 200
    assert db.updateRecipe.call_args.args[-1] == [kept]
    assert not image_file.exists()
    db.getImageReferences.assert_called_once_with("alice", IMAGE)


def test_update_keeps_removed_image_used_elsewhere(
    client, db, security, image_file, monkeypatch
):
    login_as(monkeypatch, "alice")
    db.getRecipeImages.return_value = [IMAGE]
    db.getImageReferences.return_value = (1, 0)
    assert client.put("/recipes/1", json=_recipe(images=[])).status_code == 200
    assert db.updateRecipe.call_args.args[-1] == []
    assert image_file.exists()


def test_delete_recipe_deletes_its_images(
    client, db, security, image_file, monkeypatch
):
    login_as(monkeypatch, "alice")
    db.getRecipeImages.return_value = [IMAGE]
    db.deleteRecipe.return_value = 1
    db.getImageReferences.return_value = (0, 0)
    assert client.delete("/recipes/1").status_code == 204
    assert not image_file.exists()


def _item(i: int | str, text: str = "milk"):
    return {"id": str(i), "text": text, "checked": False, "position": 0, "addedTime": 0}


@pytest.fixture
def shopping(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    login_as(monkeypatch, None)
    fake = MagicMock()
    fake.hkeys.return_value = []
    fake.hvals.return_value = []
    monkeypatch.setattr(clients, "shoppingLists", fake)
    monkeypatch.setattr(clients, "stats", MagicMock())
    return fake


def test_shopping_list_accepts_items(client, shopping):
    assert client.post(SHARED_LIST, json=[_item(1)]).status_code == 200
    shopping.hset.assert_called_once()


def test_shopping_list_rejects_oversized_item(client, shopping):
    res = client.post(
        SHARED_LIST, json=[_item(1, "x" * config.MAX_SHOPPING_LIST_ITEM_BYTES)]
    )
    assert res.status_code == 413
    shopping.hset.assert_not_called()


def test_shopping_list_rejects_non_object_items(client, shopping):
    assert client.post(SHARED_LIST, json=["id"]).status_code == 400
    assert (
        client.post(SHARED_LIST, json=[{**_item(1), "id": {"a": 1}}]).status_code == 400
    )


def test_shopping_list_full(client, shopping):
    shopping.hkeys.return_value = [
        str(i) for i in range(config.MAX_SHOPPING_LIST_ITEMS)
    ]
    # updating an existing item still works, adding a new one doesn't
    assert client.post(SHARED_LIST, json=[_item(5)]).status_code == 200
    assert client.post(SHARED_LIST, json=[_item("new")]).status_code == 413


def test_request_size_limited(client, shopping):
    body = json.dumps([_item(1)]) + " " * app.app.config["MAX_CONTENT_LENGTH"]
    res = client.post(SHARED_LIST, data=body, content_type="application/json")
    assert res.status_code == 413


def test_recipe_json_keeps_legacy_main_image():
    field = mysql.MainImage()
    assert field.output("image", {"images": json.dumps([IMAGE, "b.jpg"])}) == IMAGE
    assert field.output("image", {"images": "[]"}) == ""
