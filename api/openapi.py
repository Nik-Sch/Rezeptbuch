"""api_spec.yml's components.schemas come from the models; `python openapi.py` rewrites
them and tests/test_openapi.py fails when they are stale."""

import re
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel
from pydantic.json_schema import JsonSchemaMode, models_json_schema

from rezeptbuch import models, payloads

SPEC = Path(__file__).parent / "api_spec.yml"
REQUESTS: list[type[BaseModel]] = [
    payloads.UserRegister,
    payloads.RecipeIn,
    payloads.RecipeImagesIn,
    payloads.CommentIn,
    payloads.CommentUpdate,
    payloads.CategoryIn,
    payloads.CropIn,
    payloads.ShoppingListItem,
    payloads.Visit,
    payloads.AdminUserPatch,
    payloads.AdminPassword,
    payloads.GroupIn,
    payloads.FeedbackIn,
]
RESPONSES: list[type[BaseModel]] = [
    models.User,
    models.Recipe,
    models.Comment,
    models.Category,
    models.AdminUser,
    models.Group,
    models.UniqueRecipeLink,
    models.Feedback,
]
# from "  schemas:" up to the next components entry
BLOCK = re.compile(r"(?ms)^  schemas:\n.*?(?=^  \w)")


def schemas() -> dict[str, Any]:
    modes: list[tuple[type[BaseModel], JsonSchemaMode]] = [
        *((m, "validation") for m in REQUESTS),
        *((m, "serialization") for m in RESPONSES),
    ]
    _, top = models_json_schema(modes, ref_template="#/components/schemas/{model}")
    defs: dict[str, Any] = top["$defs"]
    # pydantic's titles only repeat the names
    for schema in defs.values():
        schema.pop("title", None)
        for prop in schema.get("properties", {}).values():
            prop.pop("title", None)
    return defs


def render() -> str:
    body = yaml.safe_dump(schemas(), sort_keys=False, width=88, allow_unicode=True)
    return "  schemas:\n" + "".join(f"    {line}\n" for line in body.splitlines())


def current() -> str:
    match = BLOCK.search(SPEC.read_text())
    assert match is not None, "api_spec.yml has no components.schemas"
    return match.group(0)


if __name__ == "__main__":
    SPEC.write_text(BLOCK.sub(lambda _: render(), SPEC.read_text(), count=1))
