from rezeptbuch.db.conn import fetchall, fetchone, write
from rezeptbuch.models import AdminUser, Group

_USERS = (
    "SELECT `user`.`id`, `user`.`user`, `user`.`groupId`, `user`.`readOnly`, "
    "`user`.`isAdmin`, UNIX_TIMESTAMP(`user`.`createdAt`) AS createdAt, "
    "UNIX_TIMESTAMP(`user`.`lastSeen`) AS lastSeen, "
    "(SELECT COUNT(*) FROM `recipe` WHERE `recipe`.`userId` = `user`.`id`) AS recipeCount, "
    "(SELECT COUNT(*) FROM `comment` WHERE `comment`.`userId` = `user`.`id`) "
    "AS commentCount, "
    "(SELECT COUNT(*) FROM `category` WHERE `category`.`userId` = `user`.`id`) "
    "AS categoryCount FROM `user`"
)


def users() -> list[AdminUser]:
    return [
        AdminUser.model_validate(row) for row in fetchall(_USERS + " ORDER BY `id`;")
    ]


def user(userId: int) -> AdminUser | None:
    row = fetchone(_USERS + " WHERE `user`.`id` = %s;", [userId])
    return None if row is None else AdminUser.model_validate(row)


def updateUser(userId: int, groupId: int | None, readOnly: bool | None) -> bool:
    """None keeps the value. False if the user doesn't exist."""
    cur = write(
        "UPDATE `user` SET `groupId` = COALESCE(%s, `groupId`), "
        "`readOnly` = COALESCE(%s, `readOnly`) WHERE `id` = %s;",
        [groupId, None if readOnly is None else int(readOnly), userId],
    )
    return cur.rowcount == 1


def setPassword(userId: int, passwordHash: str) -> bool:
    cur = write(
        "UPDATE `user` SET `encrypted` = %s WHERE `id` = %s;",
        [passwordHash, userId],
    )
    return cur.rowcount == 1


def deleteUser(userId: int):
    write("DELETE FROM `user` WHERE `id` = %s;", [userId])


def groups() -> list[Group]:
    rows = fetchall(
        "SELECT `group`.`id`, `group`.`name`, "
        "(SELECT COUNT(*) FROM `user` WHERE `user`.`groupId` = `group`.`id`) AS userCount, "
        "(SELECT COUNT(*) FROM `recipe` JOIN `user` ON `recipe`.`userId` = `user`.`id` "
        "WHERE `user`.`groupId` = `group`.`id`) AS recipeCount "
        "FROM `group` ORDER BY `group`.`id`;"
    )
    return [Group.model_validate(row) for row in rows]


def groupExists(groupId: int) -> bool:
    return fetchone("SELECT 1 FROM `group` WHERE `id` = %s;", [groupId]) is not None


def addGroup(name: str) -> int:
    cur = write("INSERT INTO `group` (`name`) VALUES (%s);", [name])
    return cur.lastrowid


def deleteGroup(groupId: int):
    write("DELETE FROM `group` WHERE `id` = %s;", [groupId])


def recipesPerMonth() -> dict[str, int]:
    rows = fetchall(
        "SELECT DATE_FORMAT(`date`, '%Y-%m') AS month, COUNT(*) AS c "
        "FROM `recipe` GROUP BY month ORDER BY month;"
    )
    return {row["month"]: row["c"] for row in rows}
