"""Redis db 1: recipe snapshots shared by link, uuid -> json, expiring."""

import json
from collections.abc import Iterator
from typing import Any, cast
from uuid import uuid4

from rezeptbuch.config import UNIQUE_RECIPE_TTL_SECONDS
from rezeptbuch.payloads import UniqueRecipe
from rezeptbuch.stores import clients


def get(uuid: str) -> Any | None:
    raw = cast(bytes | None, clients.uniqueRecipes.get(uuid))
    return None if raw is None else json.loads(raw)


def add(recipe: UniqueRecipe) -> str:
    uuid = str(uuid4())
    clients.uniqueRecipes.set(uuid, json.dumps(recipe.root))
    clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS)
    return uuid


def all() -> Iterator[tuple[str, Any, int]]:
    """(uuid, recipe, seconds until it expires) of all links."""
    for key in cast(Iterator[bytes], clients.uniqueRecipes.scan_iter()):
        raw = cast(bytes | None, clients.uniqueRecipes.get(key))
        if raw is not None:  # expired since the scan
            yield (
                key.decode(),
                json.loads(raw),
                clients.uniqueRecipes.ttl(key),
            )


def extend(uuid: str) -> bool:
    """Resets the expiry to the full lifetime of a new link; False if unknown."""
    return bool(clients.uniqueRecipes.expire(uuid, UNIQUE_RECIPE_TTL_SECONDS))
