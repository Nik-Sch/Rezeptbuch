from typing import cast
from uuid import uuid4

from passlib.hash import pbkdf2_sha256  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]


def hash(password: str) -> str:
    return cast(str, pbkdf2_sha256.hash(password))


def verify(password: str, hashed: str) -> bool:
    return cast(bool, pbkdf2_sha256.verify(password, hashed))


# verified when the user doesn't exist, so response time doesn't reveal usernames
DUMMY_HASH = hash(str(uuid4()))
