import json
from unittest.mock import MagicMock

import pytest

from rezeptbuch.models import Feedback
from rezeptbuch.routes import push

FEEDBACK = Feedback(
    id=3, user="bob", message="hi", path="/", version="abc", createdAt=1700000000
)


@pytest.fixture
def notifyAdmins(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock()
    monkeypatch.setattr(push, "notifyAdmins", mock)
    return mock


def test_send_feedback(client, db, login, notifyAdmins):
    login("alice", readOnly=True)
    db.users.adminNames.return_value = ["admin"]
    res = client.post(
        "/feedback", json={"message": "  nice app \n", "path": "/recipes/1"}
    )
    assert res.status_code == 204
    db.feedback.add.assert_called_once_with(1, "nice app", "/recipes/1", "")
    payload = notifyAdmins.call_args.kwargs["payload"]
    assert payload["type"] == "feedback"
    assert payload["body"] == "nice app"
    assert notifyAdmins.call_args.kwargs["adminNames"] == ["admin"]


@pytest.mark.parametrize(
    "body",
    [{"message": "   "}, {"message": "x" * 2001}, {"message": 1}, {"path": "/"}],
)
def test_send_feedback_rejects_bad_bodies(client, db, login, notifyAdmins, body):
    login("alice")
    assert client.post("/feedback", json=body).status_code == 400
    db.feedback.add.assert_not_called()
    notifyAdmins.assert_not_called()


def test_send_feedback_requires_login(client, db, login):
    login(None)
    assert client.post("/feedback", json={"message": "hi"}).status_code == 401
    db.feedback.add.assert_not_called()


def test_admin_lists_and_deletes_feedback(client, db, login):
    login("admin", isAdmin=True)
    db.feedback.all.return_value = [FEEDBACK]
    assert client.get("/admin/feedback").get_json() == [FEEDBACK.model_dump()]
    db.feedback.delete.return_value = True
    assert client.delete("/admin/feedback/3").status_code == 204
    db.feedback.delete.return_value = False
    assert client.delete("/admin/feedback/4").status_code == 404


def test_feedback_admin_routes_require_admin(client, db, login):
    login("alice")
    assert client.get("/admin/feedback").status_code == 403
    assert client.delete("/admin/feedback/3").status_code == 403
    db.feedback.delete.assert_not_called()


def test_notify_admins_only_pushes_to_admins(
    monkeypatch: pytest.MonkeyPatch, redisMock
):
    webpush = MagicMock()
    monkeypatch.setattr(push, "webpush", webpush)
    sub = {
        "endpoint": "https://fcm.googleapis.com/x",
        "keys": {"p256dh": "p", "auth": "a"},
    }
    stored = {
        b"admin-phone": {"sub": sub, "userName": "admin"},
        b"bob": {"sub": sub, "userName": "bob"},
    }
    redisMock.notifications.scan_iter.return_value = list(stored)
    redisMock.notifications.get.side_effect = lambda key: json.dumps(
        stored[key]
    ).encode()
    push.notifyAdmins({"type": "feedback"}, ["admin"])
    webpush.assert_called_once()
    assert json.loads(webpush.call_args.kwargs["data"]) == {"type": "feedback"}
