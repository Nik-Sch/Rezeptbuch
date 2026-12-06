from flask import Blueprint, Response, abort, request, send_file, send_from_directory
from PIL import Image

from rezeptbuch import auth, images
from rezeptbuch.errors import message
from rezeptbuch.payloads import isValidImageName
from rezeptbuch.responses import empty, respond

bp = Blueprint("images", __name__)


@bp.post("/images")
@auth.writeAccess
def upload() -> Response:
    file = request.files.get("image")
    if not file:
        return message(400, "No image")
    try:
        name = images.saveUpload(file.stream, auth.user())
    except (OSError, Image.DecompressionBombError) as e:
        images.logger.error(e)
        return message(400, "File isn't an image")
    response = respond({"name": name}, 201)
    response.autocorrect_location_header = False
    return response


@bp.get("/images/<string:name>")
def get(name: str) -> Response:
    # the image directory is the backup repo (backup.sql, .git, ...)
    if not isValidImageName(name):
        abort(404)
    try:
        width, height = int(request.args["w"]), int(request.args["h"])
    except KeyError, ValueError:
        return send_from_directory(images.IMAGE_FOLDER, name)
    try:
        output = images.thumbnail(name, width, height)
    except OSError, Image.DecompressionBombError:
        abort(404)
    return send_file(output, download_name="img.jpg", mimetype="image/jpeg")


@bp.delete("/images/<string:name>")
@auth.writeAccess
def delete(name: str) -> Response:
    if not images.exists(name):
        return message(404, "Not found")
    if not images.isUnused(auth.user(), name):
        return message(403, "image in use")
    images.delete(name)
    return empty(204)
