import json
from unittest.mock import MagicMock

import pytest
from flask.sessions import SecureCookieSessionInterface

import app


@pytest.fixture
def client():
    return app.app.test_client()


@pytest.fixture
def stats(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    fake = MagicMock()
    monkeypatch.setattr(app, "redisStatsDB", fake)
    login_as(monkeypatch, "alice")
    return fake


def login_as(monkeypatch: pytest.MonkeyPatch, user: str | None):
    monkeypatch.setattr(
        app,
        "sessionGet",
        lambda key, default=None: user if key == "userName" else default,
    )


def logout(monkeypatch: pytest.MonkeyPatch):
    login_as(monkeypatch, None)
    # unauthorized() writes the session; keep it out of redis
    monkeypatch.setattr(app.app, "session_interface", SecureCookieSessionInterface())


def visit(client, payload: object):
    # sendBeacon sends text/plain, not application/json
    return client.post(
        "/stats/visit", data=json.dumps(payload), content_type="text/plain"
    )


def test_visit_counts_combination(client, stats):
    res = visit(client, {"os": "ios", "layout": "mobile", "mode": "pwa"})
    assert res.status_code == 204
    key, field, amount = stats.hincrby.call_args.args
    assert key.startswith("stats:20")
    assert (field, amount) == ("ios|mobile|pwa", 1)


def test_visit_maps_unknown_values_to_other(client, stats):
    res = visit(client, {"os": "stats:*", "layout": 3})
    assert res.status_code == 204
    assert stats.hincrby.call_args.args[1] == "other|other|other"


def test_visit_requires_login(client, stats, monkeypatch):
    logout(monkeypatch)
    res = visit(client, {"os": "ios", "layout": "mobile", "mode": "pwa"})
    assert res.status_code == 401
    stats.hincrby.assert_not_called()


@pytest.mark.parametrize("body", ["not json", "[1, 2]"])
def test_visit_rejects_non_object(client, stats, body):
    res = client.post("/stats/visit", data=body, content_type="text/plain")
    assert res.status_code == 400
    stats.hincrby.assert_not_called()


def test_get_stats_requires_login(client, stats, monkeypatch):
    logout(monkeypatch)
    assert client.get("/stats").status_code == 401


def test_get_stats(client, stats):
    stats.scan_iter.return_value = ["stats:2026-12", "stats:2026-11"]
    stats.hgetall.side_effect = lambda key: {"ios|mobile|pwa": "3"}
    res = client.get("/stats")
    assert res.status_code == 200
    assert res.get_json() == {
        "2026-11": {"ios|mobile|pwa": 3},
        "2026-12": {"ios|mobile|pwa": 3},
    }
