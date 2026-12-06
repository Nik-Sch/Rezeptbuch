import json
from unittest.mock import MagicMock

import pytest
from conftest import FLASK_SESSION_INTERFACE

import app
from rezeptbuch import auth, config
from rezeptbuch.models import AdminUser, Group
from rezeptbuch.routes import admin

LIST_ID = "123e4567-e89b-12d3-a456-426614174000"


@pytest.fixture(autouse=True)
def asAdmin(db, login):
    login("admin", isAdmin=True)
    db.admin.groupExists.return_value = True
    db.admin.updateUser.return_value = True
    db.admin.setPassword.return_value = True


@pytest.fixture
def stats(redisMock) -> MagicMock:
    return redisMock.stats


@pytest.fixture
def lists(redisMock) -> MagicMock:
    return redisMock.shoppingLists


def adminUser(name: str, **fields: object) -> AdminUser:
    return AdminUser.model_validate(
        {
            "id": 5,
            "user": name,
            "groupId": 1,
            "readOnly": False,
            "isAdmin": False,
            "createdAt": None,
            "lastSeen": None,
            "recipeCount": 0,
            "commentCount": 0,
            "categoryCount": 0,
            **fields,
        }
    )


def test_admin_requires_login(client, login):
    login(None)
    assert client.get("/admin/users").status_code == 401


def test_admin_requires_admin(client, db, login):
    login("alice")
    res = client.get("/admin/users")
    assert res.status_code == 403
    assert res.get_json() == {"message": "Admins only"}
    assert client.patch("/admin/users/1", json={"groupId": 2}).status_code == 403
    db.admin.updateUser.assert_not_called()


def test_deleted_session_user_is_unauthorized(client, db):
    db.users.byName.return_value = None
    assert client.get("/admin/users").status_code == 401


def test_list_users(client, db):
    db.admin.users.return_value = [adminUser("alice", lastSeen=1700000000)]
    res = client.get("/admin/users")
    assert res.status_code == 200
    assert res.get_json() == [adminUser("alice", lastSeen=1700000000).model_dump()]


def test_update_user(client, db):
    res = client.patch("/admin/users/3", json={"groupId": 2, "readOnly": True})
    assert res.status_code == 204
    db.admin.updateUser.assert_called_once_with(3, 2, True)


@pytest.mark.parametrize(
    "body",
    [{"groupId": "2"}, {"groupId": True}, {"readOnly": 1}, {"readOnly": "false"}, [1]],
)
def test_update_user_rejects_bad_types(client, db, body):
    assert client.patch("/admin/users/3", json=body).status_code == 400
    db.admin.updateUser.assert_not_called()


def test_update_user_rejects_unknown_group(client, db):
    db.admin.groupExists.return_value = False
    assert client.patch("/admin/users/3", json={"groupId": 9}).status_code == 400
    db.admin.updateUser.assert_not_called()


def test_update_unknown_user(client, db):
    db.admin.updateUser.return_value = False
    assert client.patch("/admin/users/3", json={"readOnly": False}).status_code == 404


def test_set_password_length(client, db):
    url = "/admin/users/3/password"
    assert client.put(url, json={"password": "short"}).status_code == 400
    db.admin.setPassword.assert_not_called()
    assert client.put(url, json={"password": "longenough"}).status_code == 204
    userId, hashed = db.admin.setPassword.call_args.args
    assert userId == 3 and auth.pbkdf2_sha256.verify("longenough", hashed)


def test_add_group(client, db):
    db.admin.addGroup.return_value = 7
    assert client.post("/admin/groups", json={"name": " "}).status_code == 400
    res = client.post("/admin/groups", json={"name": " family "})
    assert res.status_code == 201
    assert res.get_json() == {"id": 7}
    db.admin.addGroup.assert_called_once_with("family")


def test_stats(client, db, stats):
    stats.scan_iter.side_effect = lambda pattern: {
        "stats:*": ["stats:2026-12"],
        "active:*": ["active:2026-12"],
    }[pattern]
    stats.hgetall.return_value = {"ios|mobile|pwa": "3"}
    stats.pfcount.return_value = 2
    db.admin.recipesPerMonth.return_value = {"2026-12": 5}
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
    res = client.get("/status")
    assert res.get_json() == {"username": "admin", "write": True, "admin": True}
    assert stats.pfadd.call_args.args[1] == "admin"
    db.users.touchLastSeen.assert_called_once_with(1)


def test_shopping_lists_skip_malformed_ids(client, db, stats, lists):
    subscriptions(lists, {"bob": [{"id": "sec-test", "name": "x"}, {"id": 3}]})
    lists.hlen.return_value = 0
    stats.zscore.return_value = None
    res = client.get("/admin/shoppingLists")
    assert [entry["id"] for entry in res.get_json()] == [LIST_ID]


@pytest.fixture
def cleanup(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    monkeypatch.setattr(admin, "deleteUserRedisData", fake)
    return fake


def test_delete_user(client, db, cleanup):
    db.admin.user.return_value = adminUser("spam")
    assert client.delete("/admin/users/5").status_code == 204
    db.admin.deleteUser.assert_called_once_with(5)
    cleanup.assert_called_once_with("spam")


@pytest.mark.parametrize("counts", [{"recipeCount": 1}, {"categoryCount": 2}])
def test_delete_user_with_content_conflicts(client, db, cleanup, counts):
    db.admin.user.return_value = adminUser("bob", **counts)
    assert client.delete("/admin/users/5").status_code == 409
    db.admin.deleteUser.assert_not_called()


def test_delete_admin_refused(client, db, cleanup):
    db.admin.user.return_value = adminUser("admin", isAdmin=True)
    assert client.delete("/admin/users/5").status_code == 400
    db.admin.deleteUser.assert_not_called()


def test_delete_user_redis_data(monkeypatch, stats, lists, redisMock):
    monkeypatch.setattr(app.app, "session_interface", FLASK_SESSION_INTERFACE)
    sessions = redisMock.sessions
    sessions.scan_iter.return_value = [b"session:a", b"session:b"]
    encode = FLASK_SESSION_INTERFACE.serializer.encode  # type: ignore[attr-defined]
    stored = {
        b"session:a": encode({"userName": "spam"}),
        b"session:b": encode({"userName": "bob"}),
    }
    sessions.get.side_effect = stored.get
    notifications = redisMock.notifications
    notifications.scan_iter.return_value = [b"n1", b"n2"]
    notifications.get.side_effect = lambda key: json.dumps(
        {"userName": "spam" if key == b"n1" else "bob"}
    ).encode()

    with app.app.app_context():
        admin.deleteUserRedisData("spam")

    sessions.delete.assert_called_once_with(b"session:a")
    lists.delete.assert_called_once_with("lists:spam", "spam")
    stats.zrem.assert_called_once_with("listUpdated", "spam")
    notifications.delete.assert_called_once_with(b"n1")


def test_delete_group(client, db):
    db.admin.groups.return_value = [
        Group(id=2, name="a", userCount=1, recipeCount=0),
        Group(id=3, name="b", userCount=0, recipeCount=0),
    ]
    assert client.delete("/admin/groups/0").status_code == 400
    assert client.delete("/admin/groups/2").status_code == 409
    assert client.delete("/admin/groups/9").status_code == 404
    db.admin.deleteGroup.assert_not_called()
    assert client.delete("/admin/groups/3").status_code == 204
    db.admin.deleteGroup.assert_called_once_with(3)


def test_extend_unique_recipe(client, redisMock):
    recipes = redisMock.uniqueRecipes
    recipes.expire.return_value = False
    assert client.post("/admin/uniqueRecipes/x/extend").status_code == 404
    recipes.expire.return_value = True
    res = client.post("/admin/uniqueRecipes/x/extend")
    assert res.get_json() == {"expiresIn": config.UNIQUE_RECIPE_TTL_SECONDS}
    recipes.expire.assert_called_with("x", config.UNIQUE_RECIPE_TTL_SECONDS)


def test_unique_recipes_sorted_by_expiry(client, redisMock):
    recipes = redisMock.uniqueRecipes
    stored = {b"a": {"title": "Cake"}, b"b": ["not", "a", "dict"], b"c": {"title": 3}}
    recipes.scan_iter.return_value = list(stored)
    recipes.get.side_effect = lambda key: json.dumps(stored[key]).encode()
    recipes.ttl.side_effect = {b"a": 10, b"b": 30, b"c": 20}.get
    assert client.get("/admin/uniqueRecipes").get_json() == [
        {"id": "b", "title": None, "expiresIn": 30},
        {"id": "c", "title": None, "expiresIn": 20},
        {"id": "a", "title": "Cake", "expiresIn": 10},
    ]
