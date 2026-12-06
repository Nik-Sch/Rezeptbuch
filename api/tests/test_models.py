from datetime import datetime
from decimal import Decimal
from unittest.mock import MagicMock

import pytest
from pydantic import BaseModel, field_validator
from pymysql.constants import CLIENT

import app
from rezeptbuch import validation
from rezeptbuch.db import conn
from rezeptbuch.errors import ApiError
from rezeptbuch.models import AdminUser, Comment
from rezeptbuch.payloads import CommentIn


def test_dates_keep_flask_restful_rfc822_format():
    # cached clients parse this format; changing it reorders their lists
    comment = Comment(
        id=1,
        text="t",
        userId=1,
        recipeId=1,
        date=datetime(2026, 12, 6, 15, 13, 7),
        editedDate=None,
    )
    dumped = comment.model_dump(mode="json")
    assert dumped["date"] == "Sun, 06 Dec 2026 15:13:07 -0000"
    assert dumped["editedDate"] is None


def test_unix_timestamps_from_decimal():
    user = AdminUser.model_validate(
        {
            "id": 1,
            "user": "a",
            "groupId": 0,
            "readOnly": 0,
            "isAdmin": 1,
            "createdAt": Decimal("1700000000"),
            "lastSeen": None,
            "recipeCount": 0,
            "commentCount": 0,
            "categoryCount": 0,
        }
    )
    assert (user.createdAt, user.readOnly, user.isAdmin) == (1700000000, False, True)


@pytest.mark.parametrize("recipeId", ["1", True, 1.5, None])
def test_strict_ints(recipeId: object):
    with pytest.raises(ApiError) as e:
        validation.validate(CommentIn, {"text": "t", "recipeId": recipeId})
    assert e.value.status == 400
    assert e.value.message.startswith("recipeId: ")


class Braces(BaseModel):
    x: str

    @field_validator("x")
    @classmethod
    def _x(cls, value: str) -> str:
        raise validation.userMessage("use {name}")


def test_user_messages_keep_braces():
    # pydantic treats messages as templates
    with pytest.raises(ApiError) as e:
        validation.validate(Braces, {"x": "1"})
    assert e.value.message == "use {name}"


def test_one_connection_per_request(monkeypatch: pytest.MonkeyPatch):
    connection = MagicMock()
    connect = MagicMock(return_value=connection)
    monkeypatch.setattr(conn, "connect", connect)
    with app.app.app_context():
        assert conn.connection() is conn.connection()
        connection.close.assert_not_called()
    connect.assert_called_once()
    connection.close.assert_called_once()


def test_update_rowcount_counts_matched_rows(monkeypatch: pytest.MonkeyPatch):
    # an update without changes must still report the row as found
    connect = MagicMock()
    monkeypatch.setattr(conn.pymysql, "connect", connect)
    conn.connect()
    assert connect.call_args.kwargs["client_flag"] & CLIENT.FOUND_ROWS
