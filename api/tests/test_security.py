import json
from unittest.mock import MagicMock

import pymysql
import pytest
from pydantic import ValidationError

import app
from rezeptbuch import auth, config, images
from rezeptbuch.db import users as dbUsers
from rezeptbuch.models import Recipe
from rezeptbuch.payloads import PushSubscription, isValidImageName
from rezeptbuch.routes import push

SHARED_LIST = "/shoppingLists/123e4567-e89b-12d3-a456-426614174000"
IMAGE = "a" * 64 + ".jpg"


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
    assert isValidImageName(name) is valid


def test_get_image_rejects_non_jpg(client):
    assert client.get("/images/backup.sql").status_code == 404


def _sub(endpoint: str):
    return {"endpoint": endpoint, "keys": {"p256dh": "k", "auth": "a"}}


def _isValidSubscription(sub: object) -> bool:
    try:
        PushSubscription.model_validate(sub)
    except ValidationError:
        return False
    return True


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
    assert _isValidSubscription(_sub(endpoint)) is valid


def test_push_subscription_requires_keys():
    assert not _isValidSubscription({"endpoint": "https://fcm.googleapis.com/x"})
    assert not _isValidSubscription("https://fcm.googleapis.com/x")


def test_push_subscription_stored_as_sent(client, login, redisMock):
    login("alice")
    sub = {**_sub("https://fcm.googleapis.com/x"), "expirationTime": None}
    assert client.post("/subscriptions/", json=sub).status_code == 200
    key, value = redisMock.notifications.set.call_args.args
    assert key == "session-1"
    assert json.loads(value) == {"sub": sub, "userName": "alice"}


def test_push_subscription_rejects_internal_endpoint(client, login, redisMock):
    login("alice")
    res = client.post("/subscriptions/", json=_sub("http://redis:6379/"))
    assert res.status_code == 400
    assert res.get_json() == {"message": "push endpoint not allowed"}
    redisMock.notifications.set.assert_not_called()


def test_notify_drops_disallowed_subscription(
    monkeypatch: pytest.MonkeyPatch, redisMock
):
    webpush = MagicMock()
    monkeypatch.setattr(push, "webpush", webpush)
    stored = {
        b"good": {"sub": _sub("https://fcm.googleapis.com/x"), "userName": "bob"},
        b"evil": {"sub": _sub("http://redis:6379/"), "userName": "bob"},
        b"other": {"sub": _sub("https://fcm.googleapis.com/y"), "userName": "eve"},
        b"own": {"sub": _sub("https://fcm.googleapis.com/z"), "userName": "alice"},
    }
    redisMock.notifications.scan_iter.return_value = list(stored)
    redisMock.notifications.get.side_effect = lambda key: json.dumps(
        stored[key]
    ).encode()
    push.notifyNewRecipe(
        recipe={"id": 1},
        exclude="own",
        authorGroup=1,
        groups={"alice": 1, "bob": 1, "eve": 2},
    )
    assert [c.kwargs["subscription_info"] for c in webpush.call_args_list] == [
        stored[b"good"]["sub"]
    ]
    redisMock.notifications.delete.assert_called_once_with(b"evil")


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


def test_login_throttled_after_max_failures(db, redisMock):
    db.users.passwordHash.return_value = auth.hashPassword("correct horse")
    redisMock.security.hget.return_value = str(config.LOGIN_MAX_FAILURES)
    with app.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.5"}):
        assert auth.verify_password("alice", "correct horse") is False
    redisMock.security.hget.assert_called_once_with("loginFailures", "203.0.113.5")
    db.users.passwordHash.assert_not_called()


def test_login_failure_is_counted_per_ip(db, redisMock):
    db.users.passwordHash.return_value = auth.hashPassword("correct horse")
    pipe = redisMock.security.pipeline.return_value
    with app.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.5"}):
        assert auth.verify_password("alice", "wrong") is False
        assert auth.verify_password("alice", "correct horse") is True
    pipe.hincrby.assert_called_once_with("loginFailures", "203.0.113.5", 1)
    pipe.hexpire.assert_called_once_with(
        "loginFailures", config.LOGIN_FAILURE_WINDOW_SECONDS, "203.0.113.5", nx=True
    )


def test_unknown_user_still_hashes(db, monkeypatch: pytest.MonkeyPatch):
    db.users.passwordHash.return_value = None
    verify = MagicMock(return_value=True)
    monkeypatch.setattr(auth.pbkdf2_sha256, "verify", verify)
    with app.app.test_request_context():
        assert auth.verify_password("nobody", "x") is False
    verify.assert_called_once_with("x", auth.DUMMY_HASH)


@pytest.mark.parametrize(
    "username",
    [
        "a" * 256,
        "ä" * 128,
        "evil:name",
        "session:abc",
        " alice",
        "alice ",
        "al\nice",
        "ab",
    ],
)
def test_register_rejects_bad_usernames(client, db, username: str):
    res = client.post("/users", json={"username": username, "password": "12345678"})
    assert res.status_code == 400
    db.users.add.assert_not_called()


def test_register_messages_are_shown_as_is(client, db):
    # the client shows them to the user
    res = client.post("/users", json={"username": "ab", "password": "12345678"})
    assert res.get_json() == {"message": "The username is too short (3 chars minimum)."}
    res = client.post("/users", json={"username": "abc", "password": "1234"})
    assert res.get_json() == {"message": "The password is too short (8 chars minimum)."}


def test_register_accepts_normal_username(client, db):
    db.users.add.return_value = True
    res = client.post(
        "/users", json={"username": "Jöns Müller", "password": "12345678"}
    )
    assert res.status_code == 200


def test_register_existing_username_conflicts(client, db):
    db.users.add.return_value = False
    res = client.post("/users", json={"username": "alice", "password": "12345678"})
    assert res.status_code == 409


def _insert_raises(monkeypatch: pytest.MonkeyPatch, error: Exception):
    monkeypatch.setattr(dbUsers, "write", MagicMock(side_effect=error))


def test_add_user_duplicate_returns_false(monkeypatch):
    _insert_raises(monkeypatch, pymysql.IntegrityError(1062, "Duplicate entry"))
    assert dbUsers.add("alice", "12345678") is False


def test_add_user_other_integrity_error_raises(monkeypatch):
    _insert_raises(monkeypatch, pymysql.IntegrityError(1452, "foreign key"))
    with pytest.raises(pymysql.IntegrityError):
        dbUsers.add("alice", "12345678")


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
    client, db, login, image_file, refs, uploader, deleted, redisMock
):
    login("alice")
    db.recipes.imageReferences.return_value = refs
    redisMock.security.hget.return_value = uploader
    res = client.delete(f"/images/{IMAGE}")
    assert (res.status_code == 204) is deleted
    assert image_file.exists() is not deleted


def test_delete_image_requires_write_access(client, login, image_file):
    login("alice", readOnly=True)
    res = client.delete(f"/images/{IMAGE}")
    assert res.status_code == 403
    assert res.get_json() == {"message": "no write access"}
    assert image_file.exists()


def _recipe(**extra):
    return {
        "title": "t",
        "categoryId": 1,
        "ingredients": "[]",
        "description": "d",
    } | extra


def _recipeRow(images: list[str]) -> Recipe:
    return Recipe.model_validate(
        {
            "id": 1,
            "title": "t",
            "categoryId": 1,
            "ingredients": "",
            "description": "",
            "images": json.dumps(images),
            "date": "2026-12-06T15:13:07",
            "userId": 1,
        }
    )


@pytest.mark.parametrize(
    "images",
    [
        [IMAGE, "../app/app.py"],
        ["x.jpg"] * 2 + [f"{i}.jpg" for i in range(config.MAX_RECIPE_IMAGES)],
        [{"name": IMAGE}],
    ],
)
def test_recipe_rejects_invalid_images(client, db, login, images):
    login("alice")
    recipe = _recipe(images=images)
    assert client.put("/recipes/1", json=recipe).status_code == 400
    assert client.post("/recipes", json=recipe).status_code == 400
    db.recipes.update.assert_not_called()
    db.recipes.insert.assert_not_called()


@pytest.mark.parametrize(
    "recipe",
    [
        _recipe(categoryId="2"),
        _recipe(categoryId=True),
        _recipe(title=None),
        {"title": "t", "categoryId": 1},
    ],
)
def test_recipe_rejects_lenient_types(client, db, login, recipe):
    login("alice")
    assert client.post("/recipes", json=recipe).status_code == 400
    db.recipes.insert.assert_not_called()


def test_validation_error_names_the_field(client, db, login):
    login("alice")
    res = client.post("/recipes", json={"title": "t"})
    assert res.status_code == 400
    assert res.get_json() == {"message": "categoryId: Field required"}


def test_recipe_ignores_extra_fields(client, db, login, monkeypatch):
    # the client also sends id, date and userId
    login("alice")
    db.recipes.insert.return_value = _recipeRow([])
    monkeypatch.setattr(push, "notifyNewRecipe", lambda **_: None)
    res = client.post("/recipes", json=_recipe(id=5, date="x", userId=9))
    assert res.status_code == 200


def test_recipe_dedupes_images(client, db, login, monkeypatch):
    login("alice")
    db.recipes.insert.return_value = _recipeRow([])
    monkeypatch.setattr(push, "notifyNewRecipe", lambda **_: None)
    other = "b" * 64 + ".jpg"
    client.post("/recipes", json=_recipe(images=[IMAGE, other, IMAGE]))
    assert db.recipes.insert.call_args.args[-1] == [IMAGE, other]


def test_update_without_images_keeps_them(client, db, login, image_file):
    login("alice")
    db.recipes.imagesOf.return_value = [IMAGE]
    db.recipes.imageReferences.return_value = (0, 0)
    assert client.put("/recipes/1", json=_recipe()).status_code == 200
    assert db.recipes.update.call_args.args[-1] is None
    assert image_file.exists()


def test_update_deletes_removed_images(client, db, login, image_file):
    user = login("alice")
    kept = "b" * 64 + ".jpg"
    db.recipes.imagesOf.return_value = [IMAGE, kept]
    db.recipes.imageReferences.return_value = (0, 0)
    assert client.put("/recipes/1", json=_recipe(images=[kept])).status_code == 200
    assert db.recipes.update.call_args.args[-1] == [kept]
    assert not image_file.exists()
    db.recipes.imageReferences.assert_called_once_with(user, IMAGE)


def test_update_keeps_removed_image_used_elsewhere(client, db, login, image_file):
    login("alice")
    db.recipes.imagesOf.return_value = [IMAGE]
    db.recipes.imageReferences.return_value = (1, 0)
    assert client.put("/recipes/1", json=_recipe(images=[])).status_code == 200
    assert db.recipes.update.call_args.args[-1] == []
    assert image_file.exists()


def test_delete_recipe_deletes_its_images(client, db, login, image_file):
    login("alice")
    db.recipes.imagesOf.return_value = [IMAGE]
    db.recipes.delete.return_value = True
    db.recipes.imageReferences.return_value = (0, 0)
    assert client.delete("/recipes/1").status_code == 204
    assert not image_file.exists()


def _item(i: int | str, text: str = "milk"):
    return {
        "id": str(i),
        "text": text,
        "checked": False,
        "position": 0,
        "addedTime": "t",
    }


@pytest.fixture
def shopping(login, redisMock) -> MagicMock:
    login(None)
    return redisMock.shoppingLists


def test_shopping_list_accepts_items(client, shopping):
    assert client.post(SHARED_LIST, json=[_item(1)]).status_code == 200
    shopping.hset.assert_called_once()


def test_shopping_list_keeps_unknown_item_fields(client, shopping):
    item = {**_item(1), "note": "organic"}
    assert client.post(SHARED_LIST, json=[item]).status_code == 200
    key, itemId, value = shopping.hset.call_args.args
    assert (key, itemId, json.loads(value)) == (
        SHARED_LIST.replace("/shoppingLists/", "shared:"),
        "1",
        item,
    )


def test_shopping_list_rejects_oversized_item(client, shopping):
    res = client.post(
        SHARED_LIST, json=[_item(1, "x" * config.MAX_SHOPPING_LIST_ITEM_BYTES)]
    )
    assert res.status_code == 413
    assert res.get_json() == {"message": "Element too large"}
    shopping.hset.assert_not_called()


def test_shopping_list_rejects_too_many_items(client, shopping):
    items = [_item(i) for i in range(config.MAX_SHOPPING_LIST_ITEMS + 1)]
    assert client.post(SHARED_LIST, json=items).status_code == 413
    shopping.hset.assert_not_called()


def test_shopping_list_rejects_non_object_items(client, shopping):
    assert client.post(SHARED_LIST, json=["id"]).status_code == 400
    assert (
        client.post(SHARED_LIST, json=[{**_item(1), "id": {"a": 1}}]).status_code == 400
    )
    assert client.post(SHARED_LIST, json={"id": "1"}).status_code == 400
    shopping.hset.assert_not_called()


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
    assert "message" in res.get_json()


def test_private_list_needs_no_db(client, login, db, redisMock):
    # shopping lists keep working while MySQL is down
    login("alice")
    db.users.byName.side_effect = pymysql.Error("down")
    assert client.post("/shoppingList", json=[_item(1)]).status_code == 200
    assert redisMock.shoppingLists.hset.call_args.args[0] == "alice"


def test_own_private_list_only(client, login):
    login("alice")
    assert client.post("/shoppingLists/bob", json=[_item(1)]).status_code == 401
    assert client.post("/shoppingLists/alice", json=[_item(1)]).status_code == 200


def test_list_refs_are_stored_in_a_fixed_order(client, login, redisMock):
    # removal matches the stored json string
    login("alice")
    ref = json.dumps({"id": "x", "name": "Home"})
    assert (
        client.post("/shoppingLists", json={"name": "Home", "id": "x"}).status_code
        == 200
    )
    redisMock.shoppingLists.lpush.assert_called_once_with("lists:alice", ref)
    assert (
        client.delete("/shoppingLists", json={"name": "Home", "id": "x"}).status_code
        == 200
    )
    redisMock.shoppingLists.lrem.assert_called_with("lists:alice", 0, ref)


def test_recipe_json_keeps_legacy_main_image():
    assert _recipeRow([IMAGE, "b.jpg"]).model_dump()["image"] == IMAGE
    assert _recipeRow([]).model_dump()["image"] == ""


@pytest.mark.parametrize("existing", [[], ["main.jpg"]])
def test_append_images(client, login, db, redisMock, image_file, existing):
    login("alice")
    db.recipes.lockForGroup.return_value = _recipeRow(existing).model_copy(
        update={"userId": 2}
    )
    redisMock.security.hget.return_value = "alice"
    response = client.post(
        "/recipes/1/images", json={"images": [*existing, IMAGE, IMAGE]}
    )
    assert response.status_code == 200
    assert response.json["images"] == [*existing, IMAGE]
    assert response.json["image"] == (existing or [IMAGE])[0]
    db.recipes.lockForGroup.assert_called_once_with(1, 1)
    db.recipes.setImages.assert_called_once_with(1, [*existing, IMAGE])


def test_append_requires_group_write_access(client, login, db):
    data = {"images": [IMAGE]}
    login(None)
    assert client.post("/recipes/7/images", json=data).status_code == 401
    login("alice", readOnly=True)
    assert client.post("/recipes/7/images", json=data).status_code == 403
    db.recipes.lockForGroup.assert_not_called()
    login("alice")
    db.recipes.lockForGroup.return_value = None
    assert client.post("/recipes/7/images", json=data).status_code == 404
    db.recipes.lockForGroup.assert_called_once_with(1, 7)
    db.recipes.setImages.assert_not_called()


@pytest.mark.parametrize(
    "names, uploader",
    [
        ([], "alice"),
        (["../x.jpg"], "alice"),
        (["missing.jpg"], "alice"),
        ([IMAGE], "bob"),
        ([IMAGE], None),
    ],
)
def test_reject_invalid_contributions(
    client, login, db, redisMock, image_file, names, uploader
):
    login("alice")
    db.recipes.lockForGroup.return_value = _recipeRow([])
    redisMock.security.hget.return_value = uploader
    assert client.post("/recipes/1/images", json={"images": names}).status_code == 400
    db.recipes.setImages.assert_not_called()


def test_full_gallery_allows_only_retries(client, login, db):
    login("alice")
    db.recipes.lockForGroup.return_value = _recipeRow([f"{i}.jpg" for i in range(10)])
    assert (
        client.post("/recipes/1/images", json={"images": ["0.jpg"]}).status_code == 200
    )
    assert client.post("/recipes/1/images", json={"images": [IMAGE]}).status_code == 409
    db.recipes.setImages.assert_not_called()


def test_owner_preserves_contributions(client, login, db):
    login("alice")
    db.recipes.imagesOf.return_value = ["main.jpg", IMAGE]
    data = _recipe(images=["new.jpg", "main.jpg"], originalImages=["main.jpg"])
    assert client.put("/recipes/1", json=data).status_code == 200
    assert db.recipes.update.call_args.args[-1] == ["new.jpg", "main.jpg", IMAGE]
    db.recipes.imageReferences.assert_not_called()


@pytest.mark.parametrize(
    "original, edited", [(["old.jpg"], []), ([], [f"{i}.jpg" for i in range(10)])]
)
def test_owner_gallery_conflict(client, login, db, original, edited):
    login("alice")
    db.recipes.imagesOf.return_value = [IMAGE]
    data = _recipe(images=edited, originalImages=original)
    assert client.put("/recipes/1", json=data).status_code == 409
    db.recipes.update.assert_not_called()
