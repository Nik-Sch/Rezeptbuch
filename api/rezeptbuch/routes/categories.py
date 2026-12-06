from flask import Blueprint, Response

from rezeptbuch import auth, db, validation
from rezeptbuch.payloads import CategoryIn
from rezeptbuch.responses import checksummed, respond

bp = Blueprint("categories", __name__)


@bp.get("/categories")
@auth.loginRequired
def listCategories() -> Response:
    return checksummed(
        "category", "categories", lambda: db.categories.forGroup(auth.user().groupId)
    )


@bp.post("/categories")
@auth.writeAccess
def addCategory() -> Response:
    data = validation.body(CategoryIn)
    return respond({"id": db.categories.add(auth.user(), data.name)})
