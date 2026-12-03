from unittest.mock import MagicMock

import migrations


class FakeCursor:
    def __init__(self, columns: set[str]):
        self.columns = columns
        self.statements: list[str] = []
        self.result: dict = {}

    def execute(self, query: str, params: tuple[str, ...] | list[str] = ()):
        self.statements.append(query)
        if "information_schema" in query:
            self.result = {"c": int(params[1] in self.columns)}
        elif "GET_LOCK" in query:
            self.result = {"l": 1}
        elif query.startswith("ALTER TABLE `recipe` ADD `images`"):
            self.columns.add("images")
        elif query.startswith("ALTER TABLE `recipe` DROP COLUMN `image`"):
            self.columns.discard("image")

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
    cur = run({"id", "image"})
    assert cur.columns == {"id", "images"}
    assert any("JSON_ARRAY(`image`)" in q for q in cur.statements)
    assert "RELEASE_LOCK" in cur.statements[-1]


def test_recipe_images_is_idempotent():
    cur = run({"id", "images"})
    assert not any(q.startswith(("ALTER", "UPDATE")) for q in cur.statements)
