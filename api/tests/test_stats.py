import json
from unittest.mock import MagicMock

import pytest


@pytest.fixture
def stats(login, redisMock) -> MagicMock:
    login("alice")
    return redisMock.stats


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
    assert (field, amount) == ("ios|mobile|pwa|main", 1)


def test_visit_maps_unknown_values_to_other(client, stats):
    res = visit(client, {"os": "stats:*", "layout": 3})
    assert res.status_code == 204
    assert stats.hincrby.call_args.args[1] == "other|other|other|main"


def test_visit_requires_login(client, stats, login):
    login(None)
    res = visit(client, {"os": "ios", "layout": "mobile", "mode": "pwa"})
    assert res.status_code == 401
    stats.hincrby.assert_not_called()


@pytest.mark.parametrize("body", ["not json", "[1, 2]"])
def test_visit_rejects_non_object(client, stats, body):
    res = client.post("/stats/visit", data=body, content_type="text/plain")
    assert res.status_code == 400
    stats.hincrby.assert_not_called()


def test_visit_needs_no_db(client, stats, db):
    # sent on every page load, so it must not query MySQL
    db.users.byName.side_effect = AssertionError("queried")
    assert visit(client, {"os": "ios"}).status_code == 204
    assert stats.hincrby.call_args.args[1] == "ios|other|other|main"


def test_visit_non_object_message(client, stats):
    res = client.post("/stats/visit", data="[1]", content_type="text/plain")
    assert res.get_json() == {"message": "expected a json object"}


def test_visit_counts_beta_host(client, stats):
    res = client.post(
        "/stats/visit",
        data=json.dumps({"os": "ios"}),
        content_type="text/plain",
        headers={"Host": "beta.example.org"},
    )
    assert res.status_code == 204
    assert stats.hincrby.call_args.args[1] == "ios|other|other|beta"
