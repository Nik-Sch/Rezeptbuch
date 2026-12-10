import threading

from flask import Blueprint
from flask.typing import ResponseReturnValue

from rezeptbuch import auth, db, validation
from rezeptbuch.payloads import FeedbackIn
from rezeptbuch.routes import push

bp = Blueprint("feedback", __name__)


@bp.post("/feedback")
@auth.loginRequired
def sendFeedback() -> ResponseReturnValue:
    user = auth.user()
    data = validation.body(FeedbackIn)
    db.feedback.add(user.id, data.message, data.path, data.version)
    # "type" tells the service worker this isn't a recipe; recipe pushes have none
    payload = {
        "type": "feedback",
        "title": f"Feedback from {user.user}",
        "body": data.message[:100],
        "url": "/admin?tab=feedback",
    }
    threading.Thread(
        target=push.notifyAdmins,
        kwargs={"payload": payload, "adminNames": db.users.adminNames()},
    ).start()
    return "", 204
