import json

from rezeptbuch.db.conn import fetchall, fetchone, write
from rezeptbuch.models import CurrentUser, Recipe
from rezeptbuch.payloads import RecipeIn


def forGroup(groupId: int) -> list[Recipe]:
    rows = fetchall(
        "SELECT `recipe`.* FROM `recipe` JOIN `user` ON `recipe`.`userId` = `user`.`id` "
        "WHERE `groupId` = %s;",
        [groupId],
    )
    return [Recipe.model_validate(row) for row in rows]


def get(recipeId: int) -> Recipe | None:
    row = fetchone("SELECT * FROM `recipe` WHERE `id` = %s;", [recipeId])
    return None if row is None else Recipe.model_validate(row)


def insert(user: CurrentUser, recipe: RecipeIn, images: list[str]) -> Recipe:
    cur = write(
        "INSERT INTO `recipe` (`title`, `categoryId`, `ingredients`, `description`, "
        "`images`, `userId`) VALUES (%s, %s, %s, %s, %s, %s);",
        [
            recipe.title,
            recipe.categoryId,
            recipe.ingredients,
            recipe.description,
            json.dumps(images),
            user.id,
        ],
    )
    inserted = get(cur.lastrowid)
    assert inserted is not None
    return inserted


def update(
    user: CurrentUser, recipeId: int, recipe: RecipeIn, images: list[str] | None
) -> bool:
    """images None keeps the stored ones. False if the user has no such recipe."""
    cur = write(
        "UPDATE `recipe` SET `title` = %s, `categoryId` = %s, `ingredients` = %s, "
        "`description` = %s, `images` = COALESCE(%s, `images`) "
        "WHERE `id` = %s AND `userId` = %s;",
        [
            recipe.title,
            recipe.categoryId,
            recipe.ingredients,
            recipe.description,
            None if images is None else json.dumps(images),
            recipeId,
            user.id,
        ],
    )
    return cur.rowcount == 1


def imagesOf(user: CurrentUser, recipeId: int) -> list[str] | None:
    """Images of the user's own recipe, None if it isn't theirs."""
    row = fetchone(
        "SELECT `images` FROM `recipe` WHERE `id` = %s AND `userId` = %s FOR UPDATE;",
        [recipeId, user.id],
    )
    return None if row is None else json.loads(row["images"])


def delete(user: CurrentUser, recipeId: int) -> bool:
    cur = write(
        "DELETE FROM `recipe` WHERE `id` = %s AND `userId` = %s;", [recipeId, user.id]
    )
    return cur.rowcount == 1


def imageReferences(user: CurrentUser, image: str) -> tuple[int, int]:
    """How many recipes of the user and of other users use the image."""
    row = fetchone(
        "SELECT COALESCE(SUM(`userId` = %s), 0) AS own, "
        "COALESCE(SUM(`userId` != %s), 0) AS other "
        "FROM `recipe` WHERE JSON_CONTAINS(`images`, JSON_QUOTE(%s));",
        [user.id, user.id, image],
    )
    assert row is not None
    return int(row["own"]), int(row["other"])


def lockForGroup(groupId: int, recipeId: int) -> Recipe | None:
    row = fetchone(
        "SELECT r.* FROM recipe r JOIN `user` u ON u.id = r.userId "
        "WHERE r.id = %s AND u.groupId = %s FOR UPDATE",
        [recipeId, groupId],
    )
    return None if row is None else Recipe.model_validate(row)


def setImages(recipeId: int, images: list[str]) -> None:
    """Caller holds the recipe lock and has checked group access."""
    write("UPDATE recipe SET images = %s WHERE id = %s", [json.dumps(images), recipeId])
