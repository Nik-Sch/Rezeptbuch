import hashlib
import io
from pathlib import Path

import pytest
from PIL import Image

from rezeptbuch import images

IMAGE = "a" * 64 + ".jpg"
RED, BLUE = (255, 0, 0), (0, 0, 255)
FULL = {"x": 0, "y": 0, "width": 1, "height": 1}


@pytest.fixture
def folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(images, "IMAGE_FOLDER", f"{tmp_path}/")
    return tmp_path


def _save(folder: Path, orientation: int | None = None):
    """40x20: left half red, right half blue."""
    image = Image.new("RGB", (40, 20), BLUE)
    image.paste(RED, (0, 0, 20, 20))
    exif = Image.Exif()
    if orientation:
        exif[0x0112] = orientation
    image.save(folder / IMAGE, exif=exif)


def _crop(client, folder: Path, **area: float | int) -> Image.Image:
    res = client.post(f"/images/{IMAGE}/crop", json=FULL | area)
    assert res.status_code == 201, res.get_json()
    return Image.open(folder / res.get_json()["name"]).convert("RGB")


def _close(pixel: object, color: tuple[int, int, int]) -> bool:
    assert isinstance(pixel, tuple)
    return all(abs(a - b) < 40 for a, b in zip(pixel, color, strict=False))


def test_crop_stores_a_copy(client, login, folder, redisMock):
    login("alice")
    _save(folder)
    out = _crop(client, folder, width=0.5)
    assert out.size == (20, 20)
    assert _close(out.getpixel((10, 10)), RED)
    assert (folder / IMAGE).exists()
    redisMock.security.pipeline().hset.assert_called_once()
    assert redisMock.security.pipeline().hset.call_args.args[2] == "alice"


def test_crop_follows_exif_orientation(client, login, folder):
    login("alice")
    _save(folder, orientation=6)  # shown turned 90° clockwise: red on top
    out = _crop(client, folder, height=0.5)
    assert out.size == (20, 20)
    assert _close(out.getpixel((10, 10)), RED)


@pytest.mark.parametrize(
    ("rotation", "top", "bottom"), [(90, RED, BLUE), (270, BLUE, RED)]
)
def test_crop_rotates_clockwise(client, login, folder, rotation, top, bottom):
    login("alice")
    _save(folder)
    out = _crop(client, folder, rotation=rotation)
    assert out.size == (20, 40)
    assert _close(out.getpixel((10, 5)), top)
    assert _close(out.getpixel((10, 35)), bottom)


@pytest.mark.parametrize(
    "area",
    [
        {"x": 0.6, "width": 0.5},
        {"width": 0},
        {"x": -0.1},
        {"rotation": 45},
        {"rotation": "90"},
        {"width": "1"},
    ],
)
def test_crop_rejects_invalid_area(client, login, folder, area):
    login("alice")
    _save(folder)
    res = client.post(f"/images/{IMAGE}/crop", json=FULL | area)
    assert res.status_code == 400


@pytest.mark.parametrize("name", ["b" * 64 + ".jpg", "backup.sql"])
def test_crop_unknown_image(client, login, folder, name):
    login("alice")
    _save(folder)
    assert client.post(f"/images/{name}/crop", json=FULL).status_code == 404


def test_crop_requires_write_access(client, login, folder):
    login("alice", readOnly=True)
    _save(folder)
    assert client.post(f"/images/{IMAGE}/crop", json=FULL).status_code == 403


def test_upload_is_named_by_file_hash(client, login, folder, redisMock):
    login("alice")
    data = io.BytesIO()
    Image.new("RGB", (4, 4), RED).save(data, format="PNG")
    res = client.post("/images", data={"image": (io.BytesIO(data.getvalue()), "x.png")})
    assert res.status_code == 201
    name = hashlib.sha256(data.getvalue()).hexdigest() + ".jpg"
    assert res.get_json() == {"name": name}
    assert Image.open(folder / name).format == "JPEG"
