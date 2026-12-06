import os
from typing import Any, cast

import pymysql
from flask import g
from pymysql.connections import Connection
from pymysql.constants import CLIENT
from pymysql.cursors import DictCursor

type Row = dict[str, Any]
# lazy: Connection is generic in the stubs only
type DbConnection = Connection[DictCursor]


def connect() -> DbConnection:
    return pymysql.connect(
        host=os.environ["MYSQL_HOST"],
        user=os.environ["MYSQL_USER"],
        password=os.environ["MYSQL_PASSWORD"],
        database=os.environ["MYSQL_DATABASE"],
        charset="utf8mb4",
        cursorclass=DictCursor,
        # UPDATE rowcount counts matched rows, also those already up to date
        client_flag=CLIENT.FOUND_ROWS,
    )


def connection() -> DbConnection:
    """The request's connection, opened on first use and closed on teardown."""
    if "db" not in g:
        g.db = connect()
    return cast(DbConnection, g.db)


def execute(query: str, params: list[Any] | None = None) -> DictCursor:
    cur = connection().cursor()
    cur.execute(query, params)
    return cur


def fetchone(query: str, params: list[Any] | None = None) -> Row | None:
    return execute(query, params).fetchone()


def fetchall(query: str, params: list[Any] | None = None) -> list[Row]:
    return list(execute(query, params).fetchall())


def checksum(table: str) -> int:
    """Changes whenever the table does; table must be a trusted identifier."""
    row = fetchone(f"CHECKSUM TABLE `{table}`;")
    assert row is not None
    return int(row["Checksum"])


def write(query: str, params: list[Any] | None = None) -> DictCursor:
    """Executes and commits."""
    cur = execute(query, params)
    connection().commit()
    return cur


def close(_error: BaseException | None):
    # uncommitted writes are rolled back by the server when the connection closes
    conn = cast(DbConnection | None, g.pop("db", None))
    if conn is not None:
        conn.close()
