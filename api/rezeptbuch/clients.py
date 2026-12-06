from typing import Any

import redis

# Idle pooled connections are revalidated
REDIS_KWARGS: dict[str, Any] = {
    "socket_keepalive": True,
    "health_check_interval": 30,
}

sessions = redis.Redis(host="redis", port=6379, db=2, **REDIS_KWARGS)
notifications = redis.StrictRedis(host="redis", port=6379, db=0, **REDIS_KWARGS)
uniqueRecipes = redis.StrictRedis(host="redis", port=6379, db=1, **REDIS_KWARGS)
# own pool, so long-lived SSE streams never starve the session pool
shoppingLists = redis.StrictRedis(
    host="redis",
    port=6379,
    db=2,
    decode_responses=True,
    max_connections=256,
    **REDIS_KWARGS,
)
# login throttling and image uploaders
security = redis.StrictRedis(
    host="redis", port=6379, db=3, decode_responses=True, **REDIS_KWARGS
)
# anonymous platform counters, one hash per month
stats = redis.StrictRedis(
    host="redis", port=6379, db=4, decode_responses=True, **REDIS_KWARGS
)
