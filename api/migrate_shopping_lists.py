#!/usr/bin/env python3
"""One-time, idempotent: renames bare-UUID shared lists (redis db 2) to "shared:<uuid>",
the keys rezeptbuch/routes/shoppingLists.py resolves; unrenamed lists start empty.
Run: docker compose exec api python migrate_shopping_lists.py"""

import re
from collections.abc import Iterator
from typing import cast

import redis

SHOPPING_LIST_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)


def main() -> None:
    r = redis.StrictRedis(host="redis", port=6379, db=2, decode_responses=True)

    migrated = 0
    for key in cast(Iterator[str], r.scan_iter()):
        if not SHOPPING_LIST_ID_RE.fullmatch(key):
            continue
        if r.type(key) != "hash":
            continue
        target = f"shared:{key}"
        if r.exists(target):
            print(f"skip {key}: {target} already exists")
            continue
        r.rename(key, target)
        migrated += 1
        print(f"renamed {key} -> {target}")

    print(f"done, migrated {migrated} shared list(s)")


if __name__ == "__main__":
    main()
