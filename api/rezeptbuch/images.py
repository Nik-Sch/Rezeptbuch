import os
import re
from collections.abc import Iterable

from PIL import Image

from rezeptbuch import db
from rezeptbuch.config import MAX_RECIPE_IMAGES
from rezeptbuch.stores import clients

IMAGE_FOLDER = "../images/"
IMAGE_NAME_RE = re.compile(r"[0-9A-Za-z_-]+\.jpe?g", re.IGNORECASE)
# redis hash with per-field expiry (HEXPIRE, redis >= 7.4)
IMAGE_UPLOADERS_HASH = "imageUploaders"

# guard against decompression-bomb images (PIL raises DecompressionBombError above)
Image.MAX_IMAGE_PIXELS = 64_000_000


def isValidImageName(name: str) -> bool:
    return IMAGE_NAME_RE.fullmatch(name) is not None


def parseImages(images: list[str]) -> list[str] | None:
    """Deduplicated image names (first = main), None if invalid."""
    unique = list(dict.fromkeys(images))
    if len(unique) > MAX_RECIPE_IMAGES or not all(map(isValidImageName, unique)):
        return None
    return unique


def isUnusedImage(userName: str, name: str) -> bool:
    """No recipe references the image, and no one else uploaded it recently."""
    # names are content hashes, so several recipes and uploads may share one file
    ownRefs, otherRefs = db.database.getImageReferences(userName, name)
    uploader = clients.security.hget(IMAGE_UPLOADERS_HASH, name)
    return ownRefs == 0 and otherRefs == 0 and uploader in (None, userName)


def deleteImageFile(name: str):
    try:
        os.remove(IMAGE_FOLDER + name)
    except FileNotFoundError:
        pass
    clients.security.hdel(IMAGE_UPLOADERS_HASH, name)


def deleteUnusedImages(userName: str, names: Iterable[str]):
    for name in names:
        if isValidImageName(name) and isUnusedImage(userName, name):
            deleteImageFile(name)
