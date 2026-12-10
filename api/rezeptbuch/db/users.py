import pymysql

from rezeptbuch.db.conn import fetchall, fetchone, write
from rezeptbuch.models import CurrentUser, User

ER_DUP_ENTRY = 1062  # mysql error code of a unique key violation


def byName(name: str) -> CurrentUser | None:
    row = fetchone(
        "SELECT `id`, `user`, `groupId`, `readOnly`, `isAdmin` FROM `user` "
        "WHERE `user` = %s;",
        [name],
    )
    return None if row is None else CurrentUser.model_validate(row)


def inGroup(groupId: int) -> list[User]:
    rows = fetchall(
        "SELECT `id`, `user`, `readOnly` FROM `user` WHERE `groupId` = %s;", [groupId]
    )
    return [User.model_validate(row) for row in rows]


def groupsByName() -> dict[str, int]:
    """{username: groupId}, for scoping notifications by group."""
    rows = fetchall("SELECT `user`, `groupId` FROM `user`;")
    return {row["user"]: row["groupId"] for row in rows}


def adminNames() -> list[str]:
    return [
        row["user"]
        for row in fetchall("SELECT `user` FROM `user` WHERE `isAdmin` = 1;")
    ]


def passwordHash(name: str) -> str | None:
    row = fetchone("SELECT `encrypted` FROM `user` WHERE `user` = %s;", [name])
    return None if row is None else row["encrypted"]


def add(name: str, passwordHash: str) -> bool:
    """False if the name is taken."""
    try:
        write(
            "INSERT INTO `user` (`user`, `encrypted`, `readOnly`, `groupId`, `createdAt`) "
            "VALUES (%s, %s, '0', 0, CURRENT_TIMESTAMP());",
            [name, passwordHash],
        )
    except pymysql.IntegrityError as e:
        if e.args[0] == ER_DUP_ENTRY:
            return False
        raise
    return True


def touchLastSeen(userId: int):
    """Records the user as seen, at most hourly."""
    write(
        "UPDATE `user` SET `lastSeen` = CURRENT_TIMESTAMP() WHERE `id` = %s "
        "AND (`lastSeen` IS NULL OR `lastSeen` < NOW() - INTERVAL 1 HOUR);",
        [userId],
    )
