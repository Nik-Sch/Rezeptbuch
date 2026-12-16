import hashlib
import io
import os
from collections.abc import Iterable
from typing import IO

from PIL import Image

from rezeptbuch import clients, db
from rezeptbuch.config import IMAGE_UPLOADER_TTL_SECONDS
from rezeptbuch.log import getLogger
from rezeptbuch.models import CurrentUser
from rezeptbuch.payloads import isValidImageName

logger = getLogger("recipes.images")

IMAGE_FOLDER = "../images/"
# redis hash image name -> uploader, with per-field expiry (HEXPIRE, redis >= 7.4)
IMAGE_UPLOADERS_HASH = "imageUploaders"

# guard against decompression-bomb images (PIL raises DecompressionBombError above)
Image.MAX_IMAGE_PIXELS = 64_000_000


def saveJpeg(image: Image.Image, target: str | IO[bytes]):
    try:
        image.save(target, format="JPEG", exif=image.getexif())
    except (ValueError, OSError) as e:
        logger.error(e)
        image.save(target, format="JPEG")


def store(user: CurrentUser, image: Image.Image, name: str | None = None) -> str:
    """Saves the image, named by its jpeg's content hash unless given a name."""
    output = io.BytesIO()
    saveJpeg(image, output)
    data = output.getvalue()
    name = name or hashlib.sha256(data).hexdigest() + ".jpg"
    with open(IMAGE_FOLDER + name, "wb") as file:
        file.write(data)
    # lets the uploader delete it before it is saved in a recipe
    pipe = clients.security.pipeline()
    pipe.hset(IMAGE_UPLOADERS_HASH, name, user.user)
    pipe.hexpire(IMAGE_UPLOADERS_HASH, IMAGE_UPLOADER_TTL_SECONDS, name)
    pipe.execute()
    return name


def uploadedBy(user: CurrentUser, name: str) -> bool:
    return clients.security.hget(
        IMAGE_UPLOADERS_HASH, name
    ) == user.user and os.path.isfile(IMAGE_FOLDER + name)


def isUnused(user: CurrentUser, name: str) -> bool:
    """No recipe references the image, and no one else uploaded it recently."""
    # names are content hashes, so several recipes and uploads may share one file
    own, other = db.recipes.imageReferences(user, name)
    uploader = clients.security.hget(IMAGE_UPLOADERS_HASH, name)
    return own == 0 and other == 0 and uploader in (None, user.user)


def delete(name: str):
    try:
        os.remove(IMAGE_FOLDER + name)
    except FileNotFoundError:
        pass
    clients.security.hdel(IMAGE_UPLOADERS_HASH, name)


def deleteUnused(user: CurrentUser, names: Iterable[str]):
    for name in names:
        if isValidImageName(name) and isUnused(user, name):
            delete(name)
