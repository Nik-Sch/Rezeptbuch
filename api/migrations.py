"""Schema migrations applied at api start, on top of the schema restored from backup.sql.
Each one inspects the live schema, so re-running is a no-op and older backups get upgraded."""

from collections.abc import Callable
from typing import Any

from rezeptbuch.log import getLogger

logger = getLogger("recipes.migrations")

LOCK = "rezeptbuch_migrations"


def _hasColumn(cur: Any, table: str, column: str) -> bool:
    cur.execute(
        "SELECT COUNT(*) AS c FROM information_schema.COLUMNS "
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND COLUMN_NAME = %s;",
        [table, column],
    )
    return cur.fetchone()["c"] > 0


def recipeImages(cur: Any):
    """recipe.image (one name or '') -> recipe.images (JSON list, first = main)."""
    if not _hasColumn(cur, "recipe", "images"):
        cur.execute(
            "ALTER TABLE `recipe` ADD `images` longtext NOT NULL DEFAULT '[]' "
            "CHECK (JSON_VALID(`images`)) AFTER `description`;"
        )
    if _hasColumn(cur, "recipe", "image"):
        cur.execute(
            "UPDATE `recipe` SET `images` = IF(`image` = '', '[]', JSON_ARRAY(`image`));"
        )
        cur.execute("ALTER TABLE `recipe` DROP COLUMN `image`;")
        logger.info("migrated recipe.image to recipe.images")


def userAdminAndActivity(cur: Any):
    """user.isAdmin flag plus createdAt/lastSeen (NULL = unknown, for older users)."""
    columns = {
        "isAdmin": "tinyint(1) NOT NULL DEFAULT 0",
        "createdAt": "datetime NULL DEFAULT NULL",
        "lastSeen": "datetime NULL DEFAULT NULL",
    }
    for column, definition in columns.items():
        if not _hasColumn(cur, "user", column):
            cur.execute(f"ALTER TABLE `user` ADD `{column}` {definition};")
            logger.info("added user.%s", column)


def feedback(cur: Any):
    """Messages users send to the admins."""
    cur.execute(
        "CREATE TABLE IF NOT EXISTS `feedback` ("
        "`id` int(11) NOT NULL AUTO_INCREMENT, "
        "`userId` int(11) NOT NULL, "
        "`message` text NOT NULL, "
        "`path` varchar(255) NOT NULL DEFAULT '', "
        "`version` varchar(64) NOT NULL DEFAULT '', "
        "`createdAt` timestamp NOT NULL DEFAULT current_timestamp(), "
        "PRIMARY KEY (`id`), "
        "CONSTRAINT `feedback_user` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) "
        "ON DELETE CASCADE"
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;"
    )


MIGRATIONS: list[Callable[[Any], None]] = [recipeImages, userAdminAndActivity, feedback]


def run(conn: Any):
    """Apply all migrations; the lock serializes concurrently starting workers."""
    cur = conn.cursor()
    cur.execute("SELECT GET_LOCK(%s, 120) AS l;", [LOCK])
    if cur.fetchone()["l"] != 1:
        raise RuntimeError("could not acquire the migration lock")
    try:
        for migration in MIGRATIONS:
            migration(cur)
            conn.commit()
    finally:
        cur.execute("SELECT RELEASE_LOCK(%s);", [LOCK])
        conn.close()
