"""Redis db 3: login failures per client ip and recent image uploaders, both
hashes with per-field expiry (HEXPIRE, redis >= 7.4)."""

from typing import cast

from rezeptbuch.config import (
    IMAGE_UPLOADER_TTL_SECONDS,
    LOGIN_FAILURE_WINDOW_SECONDS,
    LOGIN_MAX_FAILURES,
)
from rezeptbuch.stores import clients

LOGIN_FAILURES_HASH = "loginFailures"
IMAGE_UPLOADERS_HASH = "imageUploaders"


def loginThrottled(ip: str) -> bool:
    failures = cast(str | None, clients.security.hget(LOGIN_FAILURES_HASH, ip))
    return failures is not None and int(failures) >= LOGIN_MAX_FAILURES


def recordLoginFailure(ip: str):
    pipe = clients.security.pipeline()
    pipe.hincrby(LOGIN_FAILURES_HASH, ip, 1)
    pipe.hexpire(LOGIN_FAILURES_HASH, LOGIN_FAILURE_WINDOW_SECONDS, ip, nx=True)
    pipe.execute()


def imageUploader(name: str) -> str | None:
    return cast(str | None, clients.security.hget(IMAGE_UPLOADERS_HASH, name))


def setImageUploader(name: str, user: str):
    """Lets the uploader delete it before it is saved in a recipe."""
    pipe = clients.security.pipeline()
    pipe.hset(IMAGE_UPLOADERS_HASH, name, user)
    pipe.hexpire(IMAGE_UPLOADERS_HASH, IMAGE_UPLOADER_TTL_SECONDS, name)
    pipe.execute()


def forgetImage(name: str):
    clients.security.hdel(IMAGE_UPLOADERS_HASH, name)
