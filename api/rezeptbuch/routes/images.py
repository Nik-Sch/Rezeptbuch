import hashlib
import io
import os

from flask import abort, jsonify, make_response, request, send_file, send_from_directory
from flask_restful import Resource
from PIL import Image

from rezeptbuch import auth, db, images, restful
from rezeptbuch.config import IMAGE_UPLOADER_TTL_SECONDS
from rezeptbuch.log import getLogger
from rezeptbuch.stores import clients

logger = getLogger("recipes.images")


class ImageListAPI(Resource):
    def post(self):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        if "image" not in request.files:
            return make_response(jsonify({"error": "No image"}), 400)
        file = request.files["image"]
        if file:
            try:
                hash = hashlib.sha256()
                fb = file.read(65536)
                while len(fb) > 0:
                    hash.update(fb)
                    fb = file.read(65536)
                name = hash.hexdigest() + ".jpg"
                jpg = Image.open(file.stream).convert("RGB")
                logger.info(jpg)
                try:
                    jpg.save(images.IMAGE_FOLDER + name, exif=jpg.getexif())
                except (ValueError, OSError) as e:
                    logger.error(e)
                    jpg.save(images.IMAGE_FOLDER + name)
                # lets the uploader delete it before it is saved in a recipe
                pipe = clients.security.pipeline()
                pipe.hset(images.IMAGE_UPLOADERS_HASH, name, userName)
                pipe.hexpire(
                    images.IMAGE_UPLOADERS_HASH, IMAGE_UPLOADER_TTL_SECONDS, name
                )
                pipe.execute()
                response = jsonify({"name": name})
                response.status_code = 201
                response.autocorrect_location_header = False
                return response
            except (IOError, Image.DecompressionBombError) as e:
                logger.error(e)
                return make_response(jsonify({"error": "File isn't an image"}), 400)


class ImageAPI(Resource):
    def get(self, name: str):
        # the image directory is the backup repo (backup.sql, .git, ...)
        if not images.isValidImageName(name):
            abort(404)
        try:
            w = int(request.args["w"])  # type: ignore
            h = int(request.args["h"])  # type: ignore
        except KeyError, ValueError:
            return send_from_directory(images.IMAGE_FOLDER, name)

        try:
            im = Image.open(images.IMAGE_FOLDER + name)
            im.thumbnail((w, h))
            output = io.BytesIO()
            try:
                im.save(output, format="JPEG", exif=im.getexif())
            except (ValueError, OSError) as e:
                logger.error(e)
                im.save(output, format="JPEG")
            output.seek(0)
            return send_file(output, download_name="img.jpg", mimetype="image/jpeg")
        except IOError, Image.DecompressionBombError:
            abort(404)

    def delete(self, name: str):
        userName = auth.sessionGet("userName")
        if userName is None:
            return auth.unauthorized()
        if not db.database.hasWriteAccess(userName):
            return make_response(jsonify({"error": "no write access"}), 403)
        if not images.isValidImageName(name) or not os.path.exists(
            images.IMAGE_FOLDER + name
        ):
            return make_response("", 404)
        if not images.isUnusedImage(userName, name):
            return make_response(jsonify({"error": "image in use"}), 403)
        images.deleteImageFile(name)
        return make_response("", 204)


restful.api.add_resource(ImageListAPI, "/images", endpoint="images")
restful.api.add_resource(ImageAPI, "/images/<string:name>", endpoint="image")
