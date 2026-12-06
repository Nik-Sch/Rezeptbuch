from rezeptbuch import passwords
from rezeptbuch.db.conn import commit, execute, fetchall, fetchone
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
    """False if the user doesn't exist."""
    if fetchone("SELECT 1 FROM `user` WHERE `id` = %s;", [userId]) is None:
        return False
    if groupId is not None:
        execute("UPDATE `user` SET `groupId` = %s WHERE `id` = %s;", [groupId, userId])
    if readOnly is not None:
        execute(
            "UPDATE `user` SET `readOnly` = %s WHERE `id` = %s;",
            [int(readOnly), userId],
        )
    commit()
    return True


def setPassword(userId: int, password: str) -> bool:
    cur = execute(
        "UPDATE `user` SET `encrypted` = %s WHERE `id` = %s;",
        [passwords.hash(password), userId],
    )
    commit()
    return cur.rowcount == 1


def deleteUser(userId: int):
    execute("DELETE FROM `user` WHERE `id` = %s;", [userId])
    commit()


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
    cur = execute("INSERT INTO `group` (`name`) VALUES (%s);", [name])
    commit()
    return cur.lastrowid


def deleteGroup(groupId: int):
    execute("DELETE FROM `group` WHERE `id` = %s;", [groupId])
    commit()


def recipesPerMonth() -> dict[str, int]:
    rows = fetchall(
        "SELECT DATE_FORMAT(`date`, '%Y-%m') AS month, COUNT(*) AS c "
        "FROM `recipe` GROUP BY month ORDER BY month;"
    )
    return {row["month"]: row["c"] for row in rows}
