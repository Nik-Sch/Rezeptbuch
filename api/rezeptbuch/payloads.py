"""Request bodies and query args; extra fields are ignored unless kept on purpose."""

import json
import re
from typing import Annotated, Literal, cast, get_args
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    JsonValue,
    RootModel,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    field_validator,
    model_validator,
)

from rezeptbuch.config import (
    MAX_FEEDBACK_LENGTH,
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


def _imageNames(value: list[str]) -> list[str]:
    unique = list(dict.fromkeys(value))
    if len(unique) > MAX_RECIPE_IMAGES:
        raise userMessage("Too many images")
    if not all(map(isValidImageName, unique)):
        raise userMessage("Invalid images")
    return unique


ImageNames = Annotated[list[StrictStr], AfterValidator(_imageNames)]


class RecipeImagesIn(BaseModel):
    images: ImageNames = Field(min_length=1)


class RecipeIn(BaseModel):
    title: StrictStr
    categoryId: StrictInt
    ingredients: StrictStr
    description: StrictStr
    images: ImageNames | None = Field(
        default=None,
        description="Image names, the first is the main one. Absent on update (clients "
        "from before multiple images) keeps the stored ones.",
    )

    originalImages: ImageNames | None = Field(
        default=None,
        description="Gallery when editing began. Used to preserve concurrent additions on update.",
    )


Fraction = Annotated[StrictFloat, Field(ge=0, le=1)]


class CropIn(BaseModel):
    """Crop rect as fractions of the image after it is rotated clockwise by rotation degrees."""

    x: Fraction
    y: Fraction
    width: Annotated[StrictFloat, Field(gt=0, le=1)]
    height: Annotated[StrictFloat, Field(gt=0, le=1)]
    rotation: Literal[0, 90, 180, 270] = 0

    @model_validator(mode="after")
    def _inside(self) -> "CropIn":
        # float noise from the client may overshoot a little; the route clamps
        if self.x + self.width > 1.001 or self.y + self.height > 1.001:
            raise userMessage("The crop area exceeds the image.")
        return self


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


class ShoppingListItems(RootModel[list[ShoppingListItem]]):
    @model_validator(mode="before")
    @classmethod
    def _count(cls, data: object) -> object:
        if (
            isinstance(data, list)
            and len(cast(list[object], data)) > MAX_SHOPPING_LIST_ITEMS
        ):
            raise tooLarge("Too many elements")
        return cast(object, data)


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


class Visit(BaseModel):
    """One app open, counted per os|layout|mode|channel; other values count as "other"."""

    os: Literal["ios", "android", "windows", "macos", "linux", "other"] = "other"
    layout: Literal["mobile", "desktop", "other"] = "other"
    mode: Literal["pwa", "browser", "other"] = "other"

    @model_validator(mode="before")
    @classmethod
    def _other(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data
        values = cast(dict[str, object], data)
        return {
            name: value
            if (value := values.get(name)) in get_args(field.annotation)
            else "other"
            for name, field in cls.model_fields.items()
        }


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


class FeedbackIn(BaseModel):
    message: Annotated[
        StrictStr, BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v)
    ]
    path: Annotated[StrictStr, Field(max_length=255)] = Field(
        default="", description="The page the feedback was sent from."
    )
    version: Annotated[StrictStr, Field(max_length=64)] = Field(
        default="", description="The client's app version."
    )

    @field_validator("message")
    @classmethod
    def _message(cls, value: str) -> str:
        if not value:
            raise userMessage("expected a message")
        if len(value) > MAX_FEEDBACK_LENGTH:
            raise userMessage(
                f"The message is too long ({MAX_FEEDBACK_LENGTH} chars maximum)."
            )
        return value
