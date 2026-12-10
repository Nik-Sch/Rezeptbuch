import re
from unittest.mock import MagicMock

import migrations

USER_COLUMNS = {"user.isAdmin", "user.createdAt", "user.lastSeen"}


class FakeCursor:
    """Tracks columns as "table.column" and applies ADD/DROP COLUMN statements."""

    def __init__(self, columns: set[str]):
        self.columns = columns
        self.statements: list[str] = []
        self.result: dict = {}

    def execute(self, query: str, params: tuple[str, ...] | list[str] = ()):
        self.statements.append(query)
        if "information_schema" in query:
            self.result = {"c": int(f"{params[0]}.{params[1]}" in self.columns)}
        elif "GET_LOCK" in query:
            self.result = {"l": 1}
        elif m := re.match(r"ALTER TABLE `(\w+)` ADD `(\w+)`", query):
            self.columns.add(f"{m[1]}.{m[2]}")
        elif m := re.match(r"ALTER TABLE `(\w+)` DROP COLUMN `(\w+)`", query):
            self.columns.discard(f"{m[1]}.{m[2]}")

    def fetchone(self):
        return self.result


def run(columns: set[str]) -> FakeCursor:
    cur = FakeCursor(columns)
    conn = MagicMock()
    conn.cursor.return_value = cur
    migrations.run(conn)
    conn.close.assert_called_once()
    return cur


def test_recipe_images_migrates_legacy_column():
    cur = run({"recipe.id", "recipe.image"} | USER_COLUMNS)
    assert cur.columns == {"recipe.id", "recipe.images"} | USER_COLUMNS
    assert any("JSON_ARRAY(`image`)" in q for q in cur.statements)
    assert "RELEASE_LOCK" in cur.statements[-1]


def test_user_columns_are_added():
    cur = run({"recipe.images"})
    assert USER_COLUMNS <= cur.columns


def test_feedback_table_is_created():
    cur = run({"recipe.images"} | USER_COLUMNS)
    assert any(
        q.startswith("CREATE TABLE IF NOT EXISTS `feedback`") for q in cur.statements
    )


def test_migrations_are_idempotent():
    cur = run({"recipe.id", "recipe.images"} | USER_COLUMNS)
    assert not any(q.startswith(("ALTER", "UPDATE")) for q in cur.statements)
