import json
import logging
import os
import re

import pymysql
from flask import make_response
from flask_restful import fields, marshal
from passlib.hash import pbkdf2_sha256
from rich.console import Console
from rich.logging import RichHandler

logger = logging.getLogger("recipes.util")
logger.handlers = [RichHandler(logging.INFO, markup=True, console=Console(width=250))]
logger.setLevel(logging.INFO)

ER_DUP_ENTRY = 1062  # mysql error code of a unique key violation
IMAGE_NAME_RE = re.compile(r"[0-9A-Za-z_-]+\.jpe?g", re.IGNORECASE)


def isValidImageName(name: str) -> bool:
    return IMAGE_NAME_RE.fullmatch(name) is not None


def _toInt(value) -> int | None:
    # UNIX_TIMESTAMP() of a datetime comes back as Decimal
    return None if value is None else int(value)


class JsonList(fields.Raw):
    def format(self, value):
        return json.loads(value)


class MainImage(fields.Raw):
    """Single `image` for clients cached before multiple images."""

    def output(self, key, obj, **kwargs):
        images = json.loads(obj["images"])
        return images[0] if images else ""


class Database:
    __recipeFields = {
        "id": fields.Integer,
        "title": fields.String,
        "categoryId": fields.Integer,
        "ingredients": fields.String,
        "description": fields.String,
        "images": JsonList,
        "image": MainImage,
        "date": fields.DateTime,
        "userId": fields.Integer,
    }

    __categoryFields = {
        "id": fields.Integer,
        "name": fields.String,
        "userId": fields.Integer,
    }

    __userFields = {
        "id": fields.Integer,
        "user": fields.String,
        "readOnly": fields.Boolean,
    }

    __commentFields = {
        "id": fields.Integer,
        "text": fields.String,
        "userId": fields.Integer,
        "recipeId": fields.Integer,
        "date": fields.DateTime,
        "editedDate": fields.DateTime,
    }

    def __init__(self):
        self.connect()

    def connect(self, username=None):
        conn = pymysql.connect(
            host=os.environ["MYSQL_HOST"],
            user=os.environ["MYSQL_USER"],
            passwd=os.environ["MYSQL_PASSWORD"],
            db=os.environ["MYSQL_DATABASE"],
            charset="utf8mb4",
            cursorclass=pymysql.cursors.DictCursor,
        )
        if username is not None:
            cur = conn.cursor()
            cur.execute("SELECT id, user, groupId FROM user;")
            userId = -1
            groupId = -1
            for res in cur.fetchall():
                if res["user"] == username:
                    userId = res["id"]
                    groupId = res["groupId"]
                    break
            return conn, userId, groupId
        else:
            return conn, -1, -1

    def getUsers(self, username, lastChecksum):
        conn, _, groupId = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute("CHECKSUM TABLE `user`")
            res = cur.fetchone()
            checksum = res["Checksum"]
            if lastChecksum == checksum:
                return make_response("", 204)

            cur.execute(
                "SELECT `id`, `user`, `readOnly` FROM `user` WHERE `groupId` = %s;",
                [groupId],
            )
            users = []
            for res in cur.fetchall():
                users.append(marshal(res, self.__userFields))

            cur.execute("CHECKSUM TABLE `user`;")
            res = cur.fetchone()
            checksum = res["Checksum"]
            return {"users": users, "checksum": checksum}
        finally:
            conn.close()

    def getRecipes(self, username, lastChecksum):
        conn, userId, groupId = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute("CHECKSUM TABLE `recipe`")
            res = cur.fetchone()
            checksum = res["Checksum"]
            if lastChecksum == checksum:
                return make_response("", 204)

            cur.execute(
                "SELECT `recipe`.* FROM `recipe` JOIN `user` ON `recipe`.`userId` = `user`.`id` WHERE `groupId` = %s;",
                [groupId],
            )
            recipes = []
            for res in cur.fetchall():
                recipes.append(marshal(res, self.__recipeFields))

            cur.execute("CHECKSUM TABLE `recipe`;")
            res = cur.fetchone()
            checksum = res["Checksum"]
            return {"recipes": recipes, "checksum": checksum}
        finally:
            conn.close()

    def getRecipe(self, recipeId):
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT * FROM `recipe`  WHERE `id` = %s;",
                [recipeId],
            )
            row = cur.fetchone()
            return None if row is None else marshal(row, self.__recipeFields)
        finally:
            conn.close()

    def insertRecipe(
        self, username, title, category, ingredients, description, images: list[str]
    ):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            query = "INSERT INTO recipe(title, categoryId, ingredients, description, images, userId) VALUES (%s, %s, %s, %s, %s, %s);"
            cur.execute(
                query,
                [title, category, ingredients, description, json.dumps(images), userId],
            )
            cur.execute("SELECT LAST_INSERT_ID() as id;")
            id = cur.fetchone()["id"]
            cur.execute("SELECT * FROM recipe WHERE id = %s;", [id])
            res = cur.fetchone()
            return marshal(res, self.__recipeFields)
        finally:
            conn.commit()
            conn.close()

    def updateRecipe(
        self,
        recipeId,
        username,
        title,
        category,
        ingredients,
        description,
        images: list[str] | None,
    ):
        """images None keeps the stored ones. Returns whether the recipe exists."""
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            query = "UPDATE `recipe` SET `title` = %s, `categoryId` = %s, `ingredients` = %s, `description` = %s, `images` = COALESCE(%s, `images`) WHERE `id` = %s AND `userId` = %s;"
            params = [
                title,
                category,
                ingredients,
                description,
                None if images is None else json.dumps(images),
                recipeId,
                userId,
            ]
            if cur.execute(query, params) == 1:
                return True
            cur.execute(
                "SELECT COUNT(*) as c FROM `recipe` WHERE `id` = %s AND `userId` = %s;",
                [recipeId, userId],
            )
            return cur.fetchone()["c"] == 1
        finally:
            conn.commit()
            conn.close()

    def getRecipeImages(self, username, recipeId) -> list[str]:
        """Images of the user's own recipe, empty if it isn't theirs."""
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT `images` FROM `recipe` WHERE `id` = %s AND `userId` = %s;",
                [recipeId, userId],
            )
            row = cur.fetchone()
            return [] if row is None else json.loads(row["images"])
        finally:
            conn.close()

    def deleteRecipe(self, username, _id):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            return cur.execute(
                "DELETE FROM `recipe` WHERE `id` = %s AND `userId` = %s", [_id, userId]
            )
        finally:
            conn.commit()
            conn.close()

    def getImageReferences(self, username, image):
        """Return how many recipes of the user and of other users use the image."""
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT COALESCE(SUM(`userId` = %s), 0) as own, "
                "COALESCE(SUM(`userId` != %s), 0) as other "
                "FROM `recipe` WHERE JSON_CONTAINS(`images`, JSON_QUOTE(%s));",
                [userId, userId, image],
            )
            res = cur.fetchone()
            return int(res["own"]), int(res["other"])
        finally:
            conn.close()

    def getComments(self, username, lastChecksum):
        conn, userId, groupId = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute("CHECKSUM TABLE `comment`")
            res = cur.fetchone()
            checksum = res["Checksum"]
            if lastChecksum == checksum:
                return make_response("", 204)

            cur.execute(
                "SELECT `comment`.* FROM `comment` JOIN `user` ON `comment`.`userId` = `user`.`id` WHERE `groupId` = %s;",
                [groupId],
            )
            comments = []
            for res in cur.fetchall():
                comments.append(marshal(res, self.__commentFields))

            cur.execute("CHECKSUM TABLE `comment`;")
            res = cur.fetchone()
            checksum = res["Checksum"]
            return {"comments": comments, "checksum": checksum}
        finally:
            conn.close()

    def getComment(self, username, commentId):
        conn, userId, groupId = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT `comment`.* FROM `comment` JOIN `user` ON `comment`.`userId` = `user`.`id` WHERE `groupId` = %s and `comment`.`id` = %s;",
                [groupId, commentId],
            )
            comment = None
            for res in cur.fetchall():
                comment = marshal(res, self.__commentFields)
            if comment is not None:
                return {"comment": comment}
            else:
                return None
        finally:
            conn.close()

    def addComment(self, username, text, recipeId):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()  # todo: check if we are in the group
            cur.execute(
                "INSERT INTO comment(text, userId, recipeId) VALUES (%s, %s, %s);",
                [text, userId, recipeId],
            )
            cur.execute("SELECT LAST_INSERT_ID() as id;")
            id = cur.fetchone()["id"]
            cur.execute("SELECT * FROM comment WHERE id = %s;", [id])
            res = cur.fetchone()
            return marshal(res, self.__commentFields)
        finally:
            conn.commit()
            conn.close()

    def updateComment(self, username, commentId, text):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            query = "UPDATE `comment` SET `text` = %s, `editedDate` = CURRENT_TIMESTAMP() WHERE `id` = %s AND `userId` = %s;"
            logger.info(f"{query=}, {text=}, {commentId=}, {userId=}")
            if cur.execute(query, [text, commentId, userId]) == 1:
                return True
            else:
                cur.execute(
                    "SELECT COUNT(*) as c FROM `recipe` WHERE `id` = %s AND `userId` = %s;",
                    [commentId, userId],
                )
                return cur.fetchone()["c"] == 1
        finally:
            conn.commit()
            conn.close()

    def deleteComment(self, username, id):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            return cur.execute(
                "DELETE FROM `comment` WHERE `id` = %s AND `userId` = %s", [id, userId]
            )
        finally:
            conn.commit()
            conn.close()

    def getCategories(self, username, lastChecksum):
        conn, userId, groupId = self.connect(username)
        try:
            cur = conn.cursor()
            cur.execute("CHECKSUM TABLE `category`")
            res = cur.fetchone()
            checksum = res["Checksum"]
            if lastChecksum == checksum:
                return make_response("", 204)

            cur.execute(
                "SELECT `category`.* FROM `category` JOIN `user` ON `category`.`userId`= `user`.`id` WHERE `user`.`groupId` = %s;",
                [groupId],
            )
            categories = []
            for res in cur.fetchall():
                categories.append(marshal(res, self.__categoryFields))

            cur.execute("CHECKSUM TABLE `category`;")
            res = cur.fetchone()
            checksum = res["Checksum"]
            return {"categories": categories, "checksum": checksum}
        finally:
            conn.close()

    def insertCategory(self, username, name):
        conn, userId, _ = self.connect(username)
        try:
            cur = conn.cursor()
            query = "INSERT INTO category(name, userId) VALUES (%s, %s);"
            logger.info(f"{query=}, [{name=}, {userId=}]")
            cur.execute(query, [name, userId])
            cur.execute("SELECT LAST_INSERT_ID() as id;")
            return {"id": cur.fetchone()["id"]}
        finally:
            conn.commit()
            conn.close()

    # authentication
    def getPasswordHash(self, username):
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT `encrypted` FROM `user` WHERE `user` = %s;", [username])
            for res in cur.fetchall():
                return res["encrypted"]
        finally:
            conn.close()

    def addUser(self, username, pwd):
        conn, _, _ = self.connect()
        try:
            hash = pbkdf2_sha256.hash(pwd)
            cur = conn.cursor()
            query = (
                "INSERT INTO `user` (`user`, `encrypted`, `readOnly`, `groupId`, `createdAt`) "
                "VALUES (%s, %s, '0', 0, CURRENT_TIMESTAMP());"
            )
            try:
                return cur.execute(query, [username, hash]) == 1
            except pymysql.IntegrityError as e:
                if e.args[0] == ER_DUP_ENTRY:
                    return False
                raise
        finally:
            conn.commit()
            conn.close()

    def getUserFlags(self, username) -> dict[str, bool] | None:
        """{write, admin} for an existing user; also records them as seen."""
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT `readOnly`, `isAdmin` FROM `user` WHERE `user` = %s;",
                [username],
            )
            res = cur.fetchone()
            if res is None:
                return None
            cur.execute(
                "UPDATE `user` SET `lastSeen` = CURRENT_TIMESTAMP() WHERE `user` = %s "
                "AND (`lastSeen` IS NULL OR `lastSeen` < NOW() - INTERVAL 1 HOUR);",
                [username],
            )
            conn.commit()
            return {"write": res["readOnly"] == 0, "admin": res["isAdmin"] == 1}
        finally:
            conn.close()

    def hasWriteAccess(self, username):
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT `readOnly` FROM `user` WHERE `user` = %s;", [username])
            for res in cur.fetchall():
                return res["readOnly"] == 0
            return False
        finally:
            conn.close()

    def isAdmin(self, username) -> bool:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT `isAdmin` FROM `user` WHERE `user` = %s;", [username])
            res = cur.fetchone()
            return res is not None and res["isAdmin"] == 1
        finally:
            conn.close()

    def adminListUsers(self) -> list[dict]:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT `user`.`id`, `user`.`user`, `user`.`groupId`, `user`.`readOnly`, "
                "`user`.`isAdmin`, UNIX_TIMESTAMP(`user`.`createdAt`) AS createdAt, "
                "UNIX_TIMESTAMP(`user`.`lastSeen`) AS lastSeen, "
                "(SELECT COUNT(*) FROM `recipe` WHERE `recipe`.`userId` = `user`.`id`) "
                "AS recipeCount, "
                "(SELECT COUNT(*) FROM `comment` WHERE `comment`.`userId` = `user`.`id`) "
                "AS commentCount, "
                "(SELECT COUNT(*) FROM `category` WHERE `category`.`userId` = `user`.`id`) "
                "AS categoryCount FROM `user` ORDER BY `user`.`id`;"
            )
            return [
                {
                    "id": res["id"],
                    "user": res["user"],
                    "groupId": res["groupId"],
                    "readOnly": res["readOnly"] == 1,
                    "isAdmin": res["isAdmin"] == 1,
                    "createdAt": _toInt(res["createdAt"]),
                    "lastSeen": _toInt(res["lastSeen"]),
                    "recipeCount": res["recipeCount"],
                    "commentCount": res["commentCount"],
                    "categoryCount": res["categoryCount"],
                }
                for res in cur.fetchall()
            ]
        finally:
            conn.close()

    def adminUpdateUser(
        self, userId: int, groupId: int | None, readOnly: bool | None
    ) -> bool:
        """False if the user doesn't exist."""
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) AS c FROM `user` WHERE `id` = %s;", [userId])
            if cur.fetchone()["c"] == 0:
                return False
            if groupId is not None:
                cur.execute(
                    "UPDATE `user` SET `groupId` = %s WHERE `id` = %s;",
                    [groupId, userId],
                )
            if readOnly is not None:
                cur.execute(
                    "UPDATE `user` SET `readOnly` = %s WHERE `id` = %s;",
                    [int(readOnly), userId],
                )
            conn.commit()
            return True
        finally:
            conn.close()

    def adminSetPassword(self, userId: int, pwd: str) -> bool:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "UPDATE `user` SET `encrypted` = %s WHERE `id` = %s;",
                [pbkdf2_sha256.hash(pwd), userId],
            )
            conn.commit()
            return cur.rowcount == 1
        finally:
            conn.close()

    def adminListGroups(self) -> list[dict]:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT `group`.`id`, `group`.`name`, "
                "(SELECT COUNT(*) FROM `user` WHERE `user`.`groupId` = `group`.`id`) "
                "AS userCount, "
                "(SELECT COUNT(*) FROM `recipe` JOIN `user` ON `recipe`.`userId` = "
                "`user`.`id` WHERE `user`.`groupId` = `group`.`id`) AS recipeCount "
                "FROM `group` ORDER BY `group`.`id`;"
            )
            return list(cur.fetchall())
        finally:
            conn.close()

    def adminGetUser(self, userId: int) -> dict | None:
        """The user's name and how many rows reference them."""
        users = [u for u in self.adminListUsers() if u["id"] == userId]
        return users[0] if users else None

    def adminDeleteUser(self, userId: int):
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM `user` WHERE `id` = %s;", [userId])
            conn.commit()
        finally:
            conn.close()

    def adminDeleteGroup(self, groupId: int):
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM `group` WHERE `id` = %s;", [groupId])
            conn.commit()
        finally:
            conn.close()

    def groupExists(self, groupId: int) -> bool:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) AS c FROM `group` WHERE `id` = %s;", [groupId])
            return cur.fetchone()["c"] > 0
        finally:
            conn.close()

    def adminAddGroup(self, name: str) -> int:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("INSERT INTO `group` (`name`) VALUES (%s);", [name])
            conn.commit()
            return cur.lastrowid
        finally:
            conn.close()

    def recipesPerMonth(self) -> dict[str, int]:
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT DATE_FORMAT(`date`, '%Y-%m') AS month, COUNT(*) AS c "
                "FROM `recipe` GROUP BY month ORDER BY month;"
            )
            return {res["month"]: res["c"] for res in cur.fetchall()}
        finally:
            conn.close()

    def getUserGroups(self):
        """Return a {username: groupId} map for scoping notifications by group."""
        conn, _, _ = self.connect()
        try:
            cur = conn.cursor()
            cur.execute("SELECT `user`, `groupId` FROM `user`;")
            return {res["user"]: res["groupId"] for res in cur.fetchall()}
        finally:
            conn.close()
