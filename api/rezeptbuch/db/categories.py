from rezeptbuch.db.conn import commit, execute, fetchall
from rezeptbuch.models import Category, CurrentUser


def forGroup(groupId: int) -> list[Category]:
    rows = fetchall(
        "SELECT `category`.* FROM `category` "
        "JOIN `user` ON `category`.`userId` = `user`.`id` WHERE `user`.`groupId` = %s;",
        [groupId],
    )
    return [Category.model_validate(row) for row in rows]


def add(user: CurrentUser, name: str) -> int:
    cur = execute(
        "INSERT INTO `category` (`name`, `userId`) VALUES (%s, %s);", [name, user.id]
    )
    commit()
    return cur.lastrowid
