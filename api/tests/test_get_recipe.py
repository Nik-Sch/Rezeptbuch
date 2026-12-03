from unittest.mock import MagicMock

import pytest

import app


def _fake_row(monkeypatch: pytest.MonkeyPatch, row: dict | None) -> None:
    conn = MagicMock()
    conn.cursor.return_value.fetchone.return_value = row
    monkeypatch.setattr(app.db, "connect", lambda *_: (conn, None, None))


def _get(recipeId: int):
    return app.app.test_client().get(
        f"/recipes/{recipeId}", headers={"Express-Secret": "test-secret"}
    )


def test_missing_recipe_is_404(monkeypatch: pytest.MonkeyPatch):
    _fake_row(monkeypatch, None)
    assert _get(1).status_code == 404


def test_existing_recipe_is_returned(monkeypatch: pytest.MonkeyPatch):
    _fake_row(monkeypatch, {"id": 7, "title": "Soup", "description": "Hot"})
    res = _get(7)
    assert res.status_code == 200
    assert res.get_json()["title"] == "Soup"
