import hashlib
import io
import os

from flask import Blueprint, abort, request, send_file, send_from_directory
from flask.typing import ResponseReturnValue
from PIL import Image

from rezeptbuch import auth, clients, images
from rezeptbuch.config import IMAGE_UPLOADER_TTL_SECONDS
from rezeptbuch.errors import message
from rezeptbuch.payloads import isValidImageName
from rezeptbuch.responses import respond

bp = Blueprint("images", __name__)


@bp.post("/images")
@auth.writeAccess
def upload() -> ResponseReturnValue:
    file = request.files.get("image")
    if not file:
        return message(400, "No image")
    # named by content hash, so the same image is stored once
    name = hashlib.sha256(file.stream.read()).hexdigest() + ".jpg"
    file.stream.seek(0)
    try:
        images.saveJpeg(
            Image.open(file.stream).convert("RGB"), images.IMAGE_FOLDER + name
        )
    except (OSError, Image.DecompressionBombError) as e:
        images.logger.error(e)
        return message(400, "File isn't an image")
    # lets the uploader delete it before it is saved in a recipe
    pipe = clients.security.pipeline()
    pipe.hset(images.IMAGE_UPLOADERS_HASH, name, auth.user().user)
    pipe.hexpire(images.IMAGE_UPLOADERS_HASH, IMAGE_UPLOADER_TTL_SECONDS, name)
    pipe.execute()
    response = respond({"name": name}, 201)
    response.autocorrect_location_header = False
    return response


@bp.get("/images/<string:name>")
def get(name: str) -> ResponseReturnValue:
    # the image directory is the backup repo (backup.sql, .git, ...)
    if not isValidImageName(name):
        abort(404)
    try:
        size = int(request.args["w"]), int(request.args["h"])
    except KeyError, ValueError:
        return send_from_directory(images.IMAGE_FOLDER, name)
    try:
        image = Image.open(images.IMAGE_FOLDER + name)
        image.thumbnail(size)
        output = io.BytesIO()
        images.saveJpeg(image, output)
    except OSError, Image.DecompressionBombError:
        abort(404)
    output.seek(0)
    return send_file(output, download_name="img.jpg", mimetype="image/jpeg")


@bp.delete("/images/<string:name>")
@auth.writeAccess
def delete(name: str) -> ResponseReturnValue:
    if not isValidImageName(name) or not os.path.exists(images.IMAGE_FOLDER + name):
        return message(404, "Not found")
    if not images.isUnused(auth.user(), name):
        return message(403, "image in use")
    images.delete(name)
    return "", 204
