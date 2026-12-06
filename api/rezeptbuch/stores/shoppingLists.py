"""Redis db 2: "lists:<user>" (the user's list refs), item hashes under the bare
username (private list) or "shared:<uuid>", and a pubsub channel per hash."""

import json
import re
from collections.abc import Iterator
from typing import Any, cast

from redis.client import PubSub

from rezeptbuch.payloads import ShoppingListItem, ShoppingListRef
from rezeptbuch.stores import clients

# Shared lists use a client-generated UUID, so a shared id can never collide with
# a private list (bare username) or a flask-session key ("session:...").
SHARED_ID_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE
)


def isSharedId(listId: str) -> bool:
    return SHARED_ID_RE.fullmatch(listId) is not None


def _refsKey(user: str) -> str:
    return f"lists:{user}"


def refs(user: str) -> list[Any]:
    """The user's lists, starting with the private one."""
    key = _refsKey(user)
    if clients.shoppingLists.llen(key) == 0:
        clients.shoppingLists.lpush(key, json.dumps({"id": user, "name": "Private"}))
    return [
        json.loads(x) for x in cast(list[str], clients.shoppingLists.lrange(key, 0, -1))
    ]


def addRef(user: str, ref: ShoppingListRef):
    removeRef(user, ref)
    clients.shoppingLists.lpush(_refsKey(user), json.dumps(ref.model_dump()))


def removeRef(user: str, ref: ShoppingListRef):
    # matches the stored json string, written by addRef the same way
    clients.shoppingLists.lrem(_refsKey(user), 0, json.dumps(ref.model_dump()))


def allRefs() -> Iterator[tuple[str, str, Any]]:
    """(user, raw entry, parsed entry) of every user's lists."""
    for key in cast(Iterator[str], clients.shoppingLists.scan_iter("lists:*")):
        for raw in cast(list[str], clients.shoppingLists.lrange(key, 0, -1)):
            yield key.removeprefix("lists:"), raw, json.loads(raw)


def removeSharedEverywhere(listId: str):
    """Unsubscribes everyone from the shared list and deletes its items."""
    for user, raw, entry in allRefs():
        if entry.get("id") == listId:
            clients.shoppingLists.lrem(_refsKey(user), 0, raw)
    clients.shoppingLists.delete(f"shared:{listId}")


def sharedIds() -> set[str]:
    keys = cast(Iterator[str], clients.shoppingLists.scan_iter("shared:*"))
    return {key.removeprefix("shared:") for key in keys}


def items(key: str) -> list[Any]:
    return [json.loads(x) for x in cast(list[str], clients.shoppingLists.hvals(key))]


def itemIds(key: str) -> set[str]:
    return set(cast(list[str], clients.shoppingLists.hkeys(key)))


def itemCount(key: str) -> int:
    return clients.shoppingLists.hlen(key)


def setItems(key: str, newItems: list[ShoppingListItem]):
    for item in newItems:
        clients.shoppingLists.hset(key, item.id, json.dumps(item.model_dump()))


def deleteItems(key: str, ids: list[str]):
    for itemId in ids:
        clients.shoppingLists.hdel(key, itemId)


def publish(key: str):
    """Sends the current items to the list's open streams."""
    clients.shoppingLists.publish(key, json.dumps({"data": json.dumps(items(key))}))


def subscribe() -> PubSub:
    return clients.shoppingLists.pubsub()


def deleteUser(user: str):
    clients.shoppingLists.delete(_refsKey(user), user)
