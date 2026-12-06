import os
from datetime import timedelta

from flask import Flask
from flask_compress import Compress
from flask_session import Session
from werkzeug.middleware.proxy_fix import ProxyFix

import migrations
from rezeptbuch import db, errors, routes
from rezeptbuch.stores import clients

for name in ("FLASK_KEY", "EXPRESS_SECRET", "PUSH_PUBLIC_KEY", "PUSH_PRIVATE_KEY"):
    assert name in os.environ, f"Missing env variable {name}"

app = Flask(__name__)
# client -> swag -> proxy (nginx) -> api: both append to X-Forwarded-For
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=2)
app.secret_key = bytes(os.environ["FLASK_KEY"], "utf-8").decode("unicode_escape")
app.config["SESSION_TYPE"] = "redis"
app.config["SESSION_REDIS"] = clients.sessions
app.config["SESSION_COOKIE_SAMESITE"] = "Strict"
# plain-http dev access from other devices (browsers only exempt localhost from Secure)
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("INSECURE_SESSION_COOKIE") != "1"
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=365)
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 365 * 24 * 60 * 60
# largest request is an image upload; keep in sync with proxy/nginx.conf
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024

errors.init(app)
for blueprint in routes.blueprints:
    app.register_blueprint(blueprint)
db.conn.init(app)
Compress(app)
Session(app)

if os.environ.get("RUN_MIGRATIONS", "1") == "1":
    migrations.run(db.conn.connect())

if __name__ == "__main__":
    app.run(debug=True, port=80, host="0.0.0.0")
