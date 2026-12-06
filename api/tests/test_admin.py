import json
from unittest.mock import MagicMock

import pytest
from flask.sessions import SecureCookieSessionInterface

import app
from rezeptbuch import auth, config
from rezeptbuch import db as dbPackage
from rezeptbuch.routes import admin
from rezeptbuch.stores import clients

LIST_ID = "123e4567-e89b-12d3-a456-426614174000"


@pytest.fixture
def client():
    return app.app.test_client()


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    fake.isAdmin.return_value = True
    fake.groupExists.return_value = True
    fake.adminUpdateUser.return_value = True
    fake.adminSetPassword.return_value = True
    monkeypatch.setattr(dbPackage, "database", fake)
    login_as(monkeypatch, "admin")
    return fake


@pytest.fixture
def stats(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    monkeypatch.setattr(clients, "stats", fake)
    return fake


@pytest.fixture
def lists(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    monkeypatch.setattr(clients, "shoppingLists", fake)
    return fake


def login_as(monkeypatch: pytest.MonkeyPatch, user: str | None):
    monkeypatch.setattr(
        auth,
        "sessionGet",
        lambda key, default=None: user if key == "userName" else default,
    )


def test_admin_requires_login(client, db, monkeypatch):
    login_as(monkeypatch, None)
    # unauthorized() writes the session; keep it out of redis
    monkeypatch.setattr(app.app, "session_interface", SecureCookieSessionInterface())
    assert client.get("/admin/users").status_code == 401


def test_admin_requires_admin(client, db):
    db.isAdmin.return_value = False
    assert client.get("/admin/users").status_code == 403
    assert client.patch("/admin/users/1", json={"groupId": 2}).status_code == 403
    db.adminUpdateUser.assert_not_called()


def test_list_users(client, db):
    db.adminListUsers.return_value = [{"id": 1, "user": "alice"}]
    res = client.get("/admin/users")
    assert res.status_code == 200
    assert res.get_json() == [{"id": 1, "user": "alice"}]


def test_update_user(client, db):
    res = client.patch("/admin/users/3", json={"groupId": 2, "readOnly": True})
    assert res.status_code == 204
    db.adminUpdateUser.assert_called_once_with(3, 2, True)


@pytest.mark.parametrize(
    "body", [{"groupId": "2"}, {"groupId": True}, {"readOnly": 1}, [1]]
)
def test_update_user_rejects_bad_types(client, db, body):
    assert client.patch("/admin/users/3", json=body).status_code == 400
    db.adminUpdateUser.assert_not_called()


def test_update_user_rejects_unknown_group(client, db):
    db.groupExists.return_value = False
    assert client.patch("/admin/users/3", json={"groupId": 9}).status_code == 400
    db.adminUpdateUser.assert_not_called()


def test_update_unknown_user(client, db):
    db.adminUpdateUser.return_value = False
    assert client.patch("/admin/users/3", json={"readOnly": False}).status_code == 404


def test_set_password_length(client, db):
    url = "/admin/users/3/password"
    assert client.put(url, json={"password": "short"}).status_code == 400
    db.adminSetPassword.assert_not_called()
    assert client.put(url, json={"password": "longenough"}).status_code == 204
    db.adminSetPassword.assert_called_once_with(3, "longenough")


def test_add_group(client, db):
    db.adminAddGroup.return_value = 7
    assert client.post("/admin/groups", json={"name": " "}).status_code == 400
    res = client.post("/admin/groups", json={"name": " family "})
    assert res.status_code == 201
    assert res.get_json() == {"id": 7}
    db.adminAddGroup.assert_called_once_with("family")


def test_stats(client, db, stats):
    stats.scan_iter.side_effect = lambda pattern: {
        "stats:*": ["stats:2026-12"],
        "active:*": ["active:2026-12"],
    }[pattern]
    stats.hgetall.return_value = {"ios|mobile|pwa": "3"}
    stats.pfcount.return_value = 2
    db.recipesPerMonth.return_value = {"2026-12": 5}
    res = client.get("/admin/stats")
    assert res.get_json() == {
        "visits": {"2026-12": {"ios|mobile|pwa": 3}},
        "activeUsers": {"2026-12": 2},
        "recipes": {"2026-12": 5},
    }


def subscriptions(lists: MagicMock, data: dict[str, list[dict]]):
    lists.scan_iter.side_effect = lambda pattern: {
        "lists:*": [f"lists:{user}" for user in data],
        "shared:*": [f"shared:{LIST_ID}"],
    }[pattern]
    lists.lrange.side_effect = lambda key, *_: [
        json.dumps(entry) for entry in data[key.removeprefix("lists:")]
    ]


def test_shopping_lists(client, db, stats, lists):
    subscriptions(
        lists,
        {
            "alice": [
                {"id": "alice", "name": "Private"},
                {"id": LIST_ID, "name": "Home"},
            ],
            "bob": [{"id": LIST_ID, "name": "Alice's"}],
        },
    )
    lists.hlen.return_value = 4
    stats.zscore.return_value = 1700000000.0
    res = client.get("/admin/shoppingLists")
    assert res.get_json() == [
        {
            "id": LIST_ID,
            "itemCount": 4,
            "lastUpdated": 1700000000,
            "subscribers": [
                {"user": "alice", "name": "Home"},
                {"user": "bob", "name": "Alice's"},
            ],
        }
    ]


def test_delete_shopping_list(client, db, stats, lists):
    subscriptions(lists, {"bob": [{"id": "bob"}, {"id": LIST_ID, "name": "x"}]})
    res = client.delete(f"/admin/shoppingLists/{LIST_ID}")
    assert res.status_code == 204
    lists.lrem.assert_called_once_with(
        "lists:bob", 0, json.dumps({"id": LIST_ID, "name": "x"})
    )
    lists.delete.assert_called_once_with(f"shared:{LIST_ID}")
    stats.zrem.assert_called_once_with("listUpdated", f"shared:{LIST_ID}")


def test_delete_rejects_private_list(client, db, stats, lists):
    assert client.delete("/admin/shoppingLists/alice").status_code == 400
    lists.delete.assert_not_called()


def test_status_reports_admin(client, db, stats):
    db.getUserFlags.return_value = {"write": True, "admin": True}
    res = client.get("/status")
    assert res.get_json() == {"username": "admin", "write": True, "admin": True}
    assert stats.pfadd.call_args.args[1] == "admin"


def test_shopping_lists_skip_malformed_ids(client, db, stats, lists):
    subscriptions(lists, {"bob": [{"id": "sec-test", "name": "x"}, {"id": 3}]})
    lists.hlen.return_value = 0
    stats.zscore.return_value = None
    res = client.get("/admin/shoppingLists")
    assert [entry["id"] for entry in res.get_json()] == [LIST_ID]


def user_row(name: str, **counts: int) -> dict:
    return {
        "id": 5,
        "user": name,
        "isAdmin": False,
        "recipeCount": 0,
        "commentCount": 0,
        "categoryCount": 0,
        **counts,
    }


@pytest.fixture
def cleanup(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    monkeypatch.setattr(admin, "deleteUserRedisData", fake)
    return fake


def test_delete_user(client, db, cleanup):
    db.adminGetUser.return_value = user_row("spam")
    assert client.delete("/admin/users/5").status_code == 204
    db.adminDeleteUser.assert_called_once_with(5)
    cleanup.assert_called_once_with("spam")


@pytest.mark.parametrize("counts", [{"recipeCount": 1}, {"categoryCount": 2}])
def test_delete_user_with_content_conflicts(client, db, cleanup, counts):
    db.adminGetUser.return_value = user_row("bob", **counts)
    assert client.delete("/admin/users/5").status_code == 409
    db.adminDeleteUser.assert_not_called()


def test_delete_admin_refused(client, db, cleanup):
    db.adminGetUser.return_value = {**user_row("admin"), "isAdmin": True}
    assert client.delete("/admin/users/5").status_code == 400
    db.adminDeleteUser.assert_not_called()


def test_delete_user_redis_data(monkeypatch, stats, lists):
    sessions = MagicMock()
    sessions.scan_iter.return_value = [b"session:a", b"session:b"]
    encode = app.app.session_interface.serializer.encode  # type: ignore[attr-defined]
    stored = {
        b"session:a": encode({"userName": "spam"}),
        b"session:b": encode({"userName": "bob"}),
    }
    sessions.get.side_effect = stored.get
    monkeypatch.setitem(app.app.config, "SESSION_REDIS", sessions)
    notifications = MagicMock()
    notifications.scan_iter.return_value = [b"n1"]
    notifications.get.return_value = json.dumps({"userName": "spam"}).encode()
    monkeypatch.setattr(clients, "notifications", notifications)

    with app.app.app_context():
        admin.deleteUserRedisData("spam")

    sessions.delete.assert_called_once_with(b"session:a")
    lists.delete.assert_called_once_with("lists:spam", "spam")
    notifications.delete.assert_called_once_with(b"n1")


def test_delete_group(client, db):
    db.adminListGroups.return_value = [
        {"id": 2, "userCount": 1},
        {"id": 3, "userCount": 0},
    ]
    assert client.delete("/admin/groups/0").status_code == 400
    assert client.delete("/admin/groups/2").status_code == 409
    assert client.delete("/admin/groups/9").status_code == 404
    db.adminDeleteGroup.assert_not_called()
    assert client.delete("/admin/groups/3").status_code == 204
    db.adminDeleteGroup.assert_called_once_with(3)


def test_extend_unique_recipe(client, db, monkeypatch):
    recipes = MagicMock()
    monkeypatch.setattr(clients, "uniqueRecipes", recipes)
    recipes.expire.return_value = False
    assert client.post("/admin/uniqueRecipes/x/extend").status_code == 404
    recipes.expire.return_value = True
    res = client.post("/admin/uniqueRecipes/x/extend")
    assert res.get_json() == {"expiresIn": config.UNIQUE_RECIPE_TTL_SECONDS}
    recipes.expire.assert_called_with("x", config.UNIQUE_RECIPE_TTL_SECONDS)
