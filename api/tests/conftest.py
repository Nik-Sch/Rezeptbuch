import os
from collections.abc import Callable
from unittest.mock import MagicMock

import pytest
from flask.sessions import SecureCookieSessionInterface
from flask.testing import FlaskClient

# read when app is imported
os.environ.setdefault("FLASK_KEY", "test-key")
os.environ.setdefault("EXPRESS_SECRET", "test-secret")
os.environ.setdefault("PUSH_PUBLIC_KEY", "test-public")
os.environ.setdefault("PUSH_PRIVATE_KEY", "test-private")
os.environ.setdefault("MYSQL_HOST", "localhost")
os.environ.setdefault("MYSQL_USER", "test")
os.environ.setdefault("MYSQL_PASSWORD", "test")
os.environ.setdefault("MYSQL_DATABASE", "test")
os.environ.setdefault("RUN_MIGRATIONS", "0")

import app  # noqa: E402
from rezeptbuch import (
    auth,  # noqa: E402
    clients,  # noqa: E402
)
from rezeptbuch import db as dbPackage  # noqa: E402
from rezeptbuch.models import CurrentUser  # noqa: E402

REDIS_CLIENTS = (
    "sessions",
    "notifications",
    "uniqueRecipes",
    "shoppingLists",
    "security",
    "stats",
)
DB_MODULES = (
    "admin",
    "categories",
    "comments",
    "conn",
    "feedback",
    "recipes",
    "users",
)

# before any test swaps it, see login()
FLASK_SESSION_INTERFACE = app.app.session_interface

type Login = Callable[..., CurrentUser | None]


class FakeRedis:
    """The mocks standing in for rezeptbuch.clients."""

    def __init__(self):
        self.sessions = MagicMock()
        self.notifications = MagicMock()
        self.uniqueRecipes = MagicMock()
        self.shoppingLists = MagicMock()
        self.security = MagicMock()
        self.stats = MagicMock()
        self.security.hget.return_value = None
        self.shoppingLists.hkeys.return_value = []
        self.shoppingLists.hvals.return_value = []


@pytest.fixture(autouse=True)
def redisMock(monkeypatch: pytest.MonkeyPatch) -> FakeRedis:
    """No test talks to redis."""
    fake = FakeRedis()
    for name in REDIS_CLIENTS:
        monkeypatch.setattr(clients, name, getattr(fake, name))
    return fake


@pytest.fixture
def client() -> FlaskClient:
    return app.app.test_client()


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    """Replaces every db module; e.g. db.recipes.insert is a mock."""
    fake = MagicMock()
    for name in DB_MODULES:
        monkeypatch.setattr(dbPackage, name, getattr(fake, name))
    fake.users.byName.return_value = None
    return fake


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch, db: MagicMock) -> Login:
    def login(
        name: str | None, *, readOnly: bool = False, isAdmin: bool = False
    ) -> CurrentUser | None:
        values = {"userName": name, "id": None if name is None else "session-1"}
        monkeypatch.setattr(auth, "sessionGet", lambda key: values[key])
        user = (
            None
            if name is None
            else CurrentUser(
                id=1, user=name, groupId=1, readOnly=readOnly, isAdmin=isAdmin
            )
        )
        db.users.byName.return_value = user
        # unauthorized() writes the session; keep it out of redis
        monkeypatch.setattr(
            app.app, "session_interface", SecureCookieSessionInterface()
        )
        return user

    return login
