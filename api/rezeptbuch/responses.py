from collections.abc import Callable, Sequence

from flask import Response, jsonify, make_response
from pydantic import BaseModel
from pydantic_core import to_jsonable_python

from rezeptbuch import db, validation
from rezeptbuch.payloads import ChecksumArgs


def respond(data: object, status: int = 200) -> Response:
    """Json of models (with their serializers) and plain data."""
    return make_response(jsonify(to_jsonable_python(data)), status)


def empty(status: int = 200) -> Response:
    return make_response("", status)


def checksummed(
    table: str, key: str, load: Callable[[], Sequence[BaseModel]]
) -> Response:
    """204 while the client's ?checksum still matches the table."""
    if validation.args(ChecksumArgs).checksum == db.conn.checksum(table):
        return empty(204)
    rows = load()
    return respond({key: rows, "checksum": db.conn.checksum(table)})
