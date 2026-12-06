from rezeptbuch.db.conn import commit, execute, fetchall, fetchone
from rezeptbuch.models import Comment, CurrentUser

_FOR_GROUP = (
    "SELECT `comment`.* FROM `comment` JOIN `user` ON `comment`.`userId` = `user`.`id` "
    "WHERE `groupId` = %s"
)


def forGroup(groupId: int) -> list[Comment]:
    return [
        Comment.model_validate(row) for row in fetchall(_FOR_GROUP + ";", [groupId])
    ]


def get(groupId: int, commentId: int) -> Comment | None:
    row = fetchone(_FOR_GROUP + " AND `comment`.`id` = %s;", [groupId, commentId])
    return None if row is None else Comment.model_validate(row)


def add(user: CurrentUser, text: str, recipeId: int) -> Comment:
    cur = execute(
        "INSERT INTO `comment` (`text`, `userId`, `recipeId`) VALUES (%s, %s, %s);",
        [text, user.id, recipeId],
    )
    commit()
    comment = get(user.groupId, cur.lastrowid)
    assert comment is not None
    return comment


def update(user: CurrentUser, commentId: int, text: str) -> bool:
    """False if the user has no such comment."""
    cur = execute(
        "UPDATE `comment` SET `text` = %s, `editedDate` = CURRENT_TIMESTAMP() "
        "WHERE `id` = %s AND `userId` = %s;",
        [text, commentId, user.id],
    )
    commit()
    return cur.rowcount == 1


def delete(user: CurrentUser, commentId: int) -> bool:
    cur = execute(
        "DELETE FROM `comment` WHERE `id` = %s AND `userId` = %s;",
        [commentId, user.id],
    )
    commit()
    return cur.rowcount == 1
