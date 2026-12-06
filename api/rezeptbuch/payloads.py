"""Request bodies and query args; extra fields are ignored unless kept on purpose."""

import json
import re
from typing import Annotated, cast
from urllib.parse import urlsplit

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    JsonValue,
    RootModel,
    StrictBool,
    StrictInt,
    StrictStr,
    field_validator,
    model_validator,
)

from rezeptbuch.config import (
    MAX_RECIPE_IMAGES,
    MAX_SHOPPING_LIST_ITEM_BYTES,
    MAX_SHOPPING_LIST_ITEMS,
    MAX_USERNAME_BYTES,
)
from rezeptbuch.validation import tooLarge, userMessage

IMAGE_NAME_RE = re.compile(r"[0-9A-Za-z_-]+\.jpe?g", re.IGNORECASE)
MIN_PASSWORD_LENGTH = 8
MIN_USERNAME_LENGTH = 3


def isValidImageName(name: str) -> bool:
    # also keeps paths out: the image directory holds the backup repo
    return IMAGE_NAME_RE.fullmatch(name) is not None


def _password(value: str) -> str:
    if len(value) < MIN_PASSWORD_LENGTH:
        raise userMessage(
            f"The password is too short ({MIN_PASSWORD_LENGTH} chars minimum)."
        )
    return value


class ChecksumArgs(BaseModel):
    checksum: int | None = None


class UserRegister(BaseModel):
    username: StrictStr
    password: StrictStr

    @field_validator("username")
    @classmethod
    def _username(cls, value: str) -> str:
        if len(value) < MIN_USERNAME_LENGTH:
            raise userMessage(
                f"The username is too short ({MIN_USERNAME_LENGTH} chars minimum)."
            )
        if len(value.encode()) > MAX_USERNAME_BYTES:
            raise userMessage("The username is too long.")
        # ':' would let a username address other redis keys (session:, shared:, ...)
        if value != value.strip() or ":" in value or not value.isprintable():
            raise userMessage(
                "The username must not contain ':', control characters or "
                "leading/trailing spaces."
            )
        return value

    _checkPassword = field_validator("password")(_password)


class RecipeIn(BaseModel):
    title: StrictStr
    categoryId: StrictInt
    ingredients: StrictStr
    description: StrictStr
    images: list[StrictStr] | None = Field(
        default=None,
        description="Image names, the first is the main one. Absent on update (clients "
        "from before multiple images) keeps the stored ones.",
    )

    @field_validator("images")
    @classmethod
    def _images(cls, value: list[str] | None) -> list[str] | None:
        """Deduplicated (first = main), valid names only."""
        if value is None:
            return None
        unique = list(dict.fromkeys(value))
        if len(unique) > MAX_RECIPE_IMAGES:
            raise userMessage("Too many images")
        if not all(map(isValidImageName, unique)):
            raise userMessage("Invalid images")
        return unique


class CommentIn(BaseModel):
    text: StrictStr
    recipeId: StrictInt


class CommentUpdate(BaseModel):
    text: StrictStr


class CategoryIn(BaseModel):
    name: StrictStr


class ShoppingListRef(BaseModel):
    """An entry of a user's list of shopping lists."""

    id: StrictStr
    name: StrictStr


class ShoppingListItem(BaseModel):
    """Stored as sent, so fields the api doesn't know survive."""

    model_config = ConfigDict(extra="allow")

    id: StrictStr
    text: JsonValue
    checked: JsonValue
    position: JsonValue
    addedTime: JsonValue

    @model_validator(mode="before")
    @classmethod
    def _size(cls, data: object) -> object:
        if len(json.dumps(data)) > MAX_SHOPPING_LIST_ITEM_BYTES:
            raise tooLarge("Element too large")
        return data


def _length(data: object) -> int:
    return len(cast(list[object], data)) if isinstance(data, list) else 0


class ShoppingListItems(RootModel[list[ShoppingListItem]]):
    @model_validator(mode="before")
    @classmethod
    def _count(cls, data: object) -> object:
        if _length(data) > MAX_SHOPPING_LIST_ITEMS:
            raise tooLarge("Too many elements")
        return data


# The api POSTs to subscription endpoints, so only the browsers' push services
# are allowed (otherwise a subscription could target internal hosts).
PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
)
PUSH_SERVICE_HOST_SUFFIXES = (".notify.windows.com", ".push.apple.com")


class PushKeys(BaseModel):
    model_config = ConfigDict(extra="allow")

    p256dh: StrictStr
    auth: StrictStr


class PushSubscription(BaseModel):
    """A browser's PushSubscription.toJSON(), stored as sent."""

    model_config = ConfigDict(extra="allow")

    endpoint: StrictStr
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _allowedEndpoint(cls, value: str) -> str:
        try:
            url = urlsplit(value)
            port = url.port
        except ValueError:
            raise userMessage("push endpoint not allowed") from None
        host = url.hostname or ""
        if not (
            url.scheme == "https"
            and port is None
            and url.username is None
            and (
                host in PUSH_SERVICE_HOSTS or host.endswith(PUSH_SERVICE_HOST_SUFFIXES)
            )
        ):
            raise userMessage("push endpoint not allowed")
        return value


STATS_FIELDS = {
    "os": ("ios", "android", "windows", "macos", "linux"),
    "layout": ("mobile", "desktop"),
    "mode": ("pwa", "browser"),
}


def _statsValue(key: str):
    allowed = STATS_FIELDS[key]
    return BeforeValidator(
        lambda v: v if isinstance(v, str) and v in allowed else "other"
    )


def _statsField(key: str):
    return Field(
        default="other",
        validate_default=True,
        description=f"One of {', '.join(STATS_FIELDS[key])}; anything else counts as other.",
    )


class Visit(BaseModel):
    """One app open, counted per os|layout|mode."""

    os: Annotated[str, _statsValue("os")] = _statsField("os")
    layout: Annotated[str, _statsValue("layout")] = _statsField("layout")
    mode: Annotated[str, _statsValue("mode")] = _statsField("mode")

    def field(self) -> str:
        return f"{self.os}|{self.layout}|{self.mode}"


class UniqueRecipe(RootModel[dict[str, JsonValue]]):
    """A recipe snapshot shared by link; the api only reads its title."""


class AdminUserPatch(BaseModel):
    groupId: StrictInt | None = None
    readOnly: StrictBool | None = None


class AdminPassword(BaseModel):
    password: StrictStr

    _checkPassword = field_validator("password")(_password)


class GroupIn(BaseModel):
    name: Annotated[
        StrictStr, BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v)
    ]

    @field_validator("name")
    @classmethod
    def _nonEmpty(cls, value: str) -> str:
        if not value:
            raise userMessage("expected a name")
        return value
