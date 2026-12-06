import pymysql
import redis
from flask import Flask, jsonify, make_response

from rezeptbuch.log import getLogger

logger = getLogger("recipes.errors")


def handle_redis_error(error: redis.RedisError):
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("redis error")
    return make_response(jsonify({"error": "Service temporarily unavailable"}), 503)


def handle_db_error(error: pymysql.Error):
    # 503 is retryable; a bare exception would surface as a hard 500
    logger.exception("database error")
    return make_response(jsonify({"error": "Service temporarily unavailable"}), 503)


def remove_header(response):
    # browsers would open their basic auth dialog
    del response.headers["www-authenticate"]
    return response


def init(app: Flask):
    app.register_error_handler(redis.RedisError, handle_redis_error)
    app.register_error_handler(pymysql.Error, handle_db_error)
    app.after_request(remove_header)
