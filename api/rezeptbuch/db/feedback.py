from rezeptbuch.db.conn import fetchall, write
from rezeptbuch.models import Feedback


def add(userId: int, message: str, path: str, version: str) -> int:
    cur = write(
        "INSERT INTO `feedback` (`userId`, `message`, `path`, `version`) "
        "VALUES (%s, %s, %s, %s);",
        [userId, message, path, version],
    )
    return cur.lastrowid


def all() -> list[Feedback]:
    rows = fetchall(
        "SELECT `feedback`.`id`, `user`.`user`, `feedback`.`message`, `feedback`.`path`, "
        "`feedback`.`version`, UNIX_TIMESTAMP(`feedback`.`createdAt`) AS createdAt "
        "FROM `feedback` JOIN `user` ON `feedback`.`userId` = `user`.`id` "
        "ORDER BY `feedback`.`id` DESC;"
    )
    return [Feedback.model_validate(row) for row in rows]


def delete(feedbackId: int) -> bool:
    cur = write("DELETE FROM `feedback` WHERE `id` = %s;", [feedbackId])
    return cur.rowcount == 1
