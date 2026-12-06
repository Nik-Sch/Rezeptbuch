import hashlib
import io
import os
from collections.abc import Iterable
from typing import IO

from PIL import Image

from rezeptbuch import db
from rezeptbuch.log import getLogger
from rezeptbuch.models import CurrentUser
from rezeptbuch.payloads import isValidImageName
from rezeptbuch.stores import security

logger = getLogger("recipes.images")

IMAGE_FOLDER = "../images/"

# guard against decompression-bomb images (PIL raises DecompressionBombError above)
Image.MAX_IMAGE_PIXELS = 64_000_000


def _saveJpeg(image: Image.Image, target: str | IO[bytes]):
    try:
        image.save(target, format="JPEG", exif=image.getexif())
    except (ValueError, OSError) as e:
        logger.error(e)
        image.save(target, format="JPEG")


def saveUpload(stream: IO[bytes], user: CurrentUser) -> str:
    """Stores the upload as jpg named by its content hash; raises if it's no image."""
    digest = hashlib.sha256()
    while chunk := stream.read(65536):
        digest.update(chunk)
    stream.seek(0)
    name = digest.hexdigest() + ".jpg"
    _saveJpeg(Image.open(stream).convert("RGB"), IMAGE_FOLDER + name)
    security.setImageUploader(name, user.user)
    return name


def thumbnail(name: str, width: int, height: int) -> io.BytesIO:
    image = Image.open(IMAGE_FOLDER + name)
    image.thumbnail((width, height))
    output = io.BytesIO()
    _saveJpeg(image, output)
    output.seek(0)
    return output


def exists(name: str) -> bool:
    return isValidImageName(name) and os.path.exists(IMAGE_FOLDER + name)


def isUnused(user: CurrentUser, name: str) -> bool:
    """No recipe references the image, and no one else uploaded it recently."""
    # names are content hashes, so several recipes and uploads may share one file
    own, other = db.recipes.imageReferences(user, name)
    return own == 0 and other == 0 and security.imageUploader(name) in (None, user.user)


def delete(name: str):
    try:
        os.remove(IMAGE_FOLDER + name)
    except FileNotFoundError:
        pass
    security.forgetImage(name)


def deleteUnused(user: CurrentUser, names: Iterable[str]):
    for name in names:
        if isValidImageName(name) and isUnused(user, name):
            delete(name)
