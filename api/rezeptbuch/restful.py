from typing import Any

import pymysql
import redis
from flask_restful import Api, reqparse

# bound to the app in app.py, after the routes registered their resources
api = Api()

checksumRequestParser = reqparse.RequestParser()
checksumRequestParser.add_argument(
    "checksum", type=int, required=False, help="No checksum provided", location="args"
)

_flask_restful_error_router = api.error_router


def _error_router(original_handler: Any, e: Exception):
    # report pymysql and redis errors, others get the default 500 by flask
    if isinstance(e, (pymysql.Error, redis.RedisError)):
        return original_handler(e)
    return _flask_restful_error_router(original_handler, e)


# set before init_app, which installs it as the app's exception handler
api.error_router = _error_router
