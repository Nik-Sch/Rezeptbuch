import os

assert "FLASK_KEY" in os.environ, "Missing env variable FLASK_KEY"
assert "EXPRESS_SECRET" in os.environ, "Missing env variable EXPRESS_SECRET"
assert "PUSH_PUBLIC_KEY" in os.environ, "Missing env variable PUSH_PUBLIC_KEY"
assert "PUSH_PRIVATE_KEY" in os.environ, "Missing env variable PUSH_PRIVATE_KEY"

MAX_USERNAME_BYTES = 255  # user.user is varchar(255)
MAX_SHOPPING_LIST_ITEMS = 1000
MAX_SHOPPING_LIST_ITEM_BYTES = 4096

LOGIN_MAX_FAILURES = 10
LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60

UNIQUE_RECIPE_TTL_SECONDS = 60 * 60 * 24 * 30
IMAGE_UPLOADER_TTL_SECONDS = 7 * 24 * 60 * 60
MAX_RECIPE_IMAGES = 10

SSE_KEEPALIVE_SECONDS = 15.0

# new users register into this group (Database.addUser)
PENDING_GROUP_ID = 0
