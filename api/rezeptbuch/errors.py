import json

import pymysql
import redis
from flask import Response, jsonify, make_response
from werkzeug.exceptions import HTTPException
from werkzeug.wrappers import Response as WerkzeugResponse

from rezeptbuch.log import getLogger

logger = getLogger("recipes.errors")


class ApiError(Exception):
    """Answers the request with {"message": message} and the status."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def message(status: int, text: str) -> Response:
    return make_response(jsonify({"message": text}), status)


def handle_http_exception(error: HTTPException) -> WerkzeugResponse:
    # werkzeug's response keeps headers such as Allow on a 405
    response = error.get_response()
    response.set_data(json.dumps({"message": error.description or error.name}))
    response.content_type = "application/json"
    return response


def handle_backend_error(error: redis.RedisError | pymysql.Error) -> Response:
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("backend unavailable")
    return message(503, "Service temporarily unavailable")


def remove_header(response: Response) -> Response:
    # browsers would open their basic auth dialog
    del response.headers["www-authenticate"]
    return response
