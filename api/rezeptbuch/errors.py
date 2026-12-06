import json

import pymysql
import redis
from flask import Flask, Response, jsonify, make_response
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


def handle_api_error(error: ApiError) -> Response:
    return message(error.status, error.message)


def handle_http_exception(error: HTTPException) -> WerkzeugResponse:
    # werkzeug's response keeps headers such as Allow on a 405
    response = error.get_response()
    response.set_data(json.dumps({"message": error.description or error.name}))
    response.content_type = "application/json"
    return response


def handle_redis_error(error: redis.RedisError) -> Response:
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("redis error")
    return message(503, "Service temporarily unavailable")


def handle_db_error(error: pymysql.Error) -> Response:
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("database error")
    return message(503, "Service temporarily unavailable")


def remove_header(response: Response) -> Response:
    # browsers would open their basic auth dialog
    del response.headers["www-authenticate"]
    return response


def init(app: Flask):
    app.register_error_handler(ApiError, handle_api_error)
    app.register_error_handler(HTTPException, handle_http_exception)
    app.register_error_handler(redis.RedisError, handle_redis_error)
    app.register_error_handler(pymysql.Error, handle_db_error)
    app.after_request(remove_header)
