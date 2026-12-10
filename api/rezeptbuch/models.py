"""Rows as the api returns them; the wire format of cached clients must not change."""

from calendar import timegm
from datetime import datetime
from decimal import Decimal
from email.utils import formatdate
from typing import Annotated

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Json,
    PlainSerializer,
    WithJsonSchema,
    computed_field,
)

Rfc822 = Annotated[
    datetime,
    # naive db timestamps are UTC, e.g. "Sun, 06 Dec 2026 15:13:07 -0000"
    PlainSerializer(lambda v: formatdate(timegm(v.utctimetuple())), return_type=str),
    WithJsonSchema(
        {"type": "string", "examples": ["Sun, 06 Dec 2026 15:13:07 -0000"]},
        mode="serialization",
    ),
]
# UNIX_TIMESTAMP() of a datetime comes back as Decimal
UnixTime = Annotated[
    int | None, BeforeValidator(lambda v: int(v) if isinstance(v, Decimal) else v)
]


class Model(BaseModel):
    model_config = ConfigDict(frozen=True)


class CurrentUser(Model):
    id: int
    user: str
    groupId: int
    readOnly: bool
    isAdmin: bool


class Recipe(Model):
    id: int
    title: str
    categoryId: int
    ingredients: str
    description: str
    images: Json[list[str]]
    date: Rfc822
    userId: int

    @computed_field
    @property
    def image(self) -> str:
        """Single main image for clients cached before multiple images."""
        return self.images[0] if self.images else ""


class Comment(Model):
    id: int
    text: str
    userId: int
    recipeId: int
    date: Rfc822
    editedDate: Rfc822 | None


class Category(Model):
    id: int
    name: str
    userId: int


class User(Model):
    id: int
    user: str
    readOnly: bool


class AdminUser(Model):
    id: int
    user: str
    groupId: int
    readOnly: bool
    isAdmin: bool
    createdAt: UnixTime
    lastSeen: UnixTime
    recipeCount: int
    commentCount: int
    categoryCount: int


class Feedback(Model):
    id: int
    user: str
    message: str
    path: str
    version: str
    createdAt: UnixTime


class UniqueRecipeLink(Model):
    id: str
    title: str | None
    expiresIn: int


class Group(Model):
    id: int
    name: str
    userCount: int
    recipeCount: int
