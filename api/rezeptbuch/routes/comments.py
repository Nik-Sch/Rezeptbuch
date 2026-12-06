from flask import Blueprint, Response

from rezeptbuch import auth, db, validation
from rezeptbuch.errors import message
from rezeptbuch.payloads import CommentIn, CommentUpdate
from rezeptbuch.responses import checksummed, empty, respond

bp = Blueprint("comments", __name__)


@bp.get("/comments")
@auth.loginRequired
def listComments() -> Response:
    return checksummed(
        "comment", "comments", lambda: db.comments.forGroup(auth.user().groupId)
    )


@bp.post("/comments")
@auth.writeAccess
def addComment() -> Response:
    data = validation.body(CommentIn)
    return respond(db.comments.add(auth.user(), data.text, data.recipeId))


@bp.get("/comments/<int:commentId>")
@auth.loginRequired
def getComment(commentId: int) -> Response:
    comment = db.comments.get(auth.user().groupId, commentId)
    if comment is None:
        return message(404, "Not found")
    return respond({"comment": comment})


@bp.put("/comments/<int:commentId>")
@auth.writeAccess
def updateComment(commentId: int) -> Response:
    data = validation.body(CommentUpdate)
    if not db.comments.update(auth.user(), commentId, data.text):
        return message(404, "No comment updated")
    return empty()


@bp.delete("/comments/<int:commentId>")
@auth.writeAccess
def deleteComment(commentId: int) -> Response:
    if not db.comments.delete(auth.user(), commentId):
        return message(404, "Not found")
    return empty(204)
