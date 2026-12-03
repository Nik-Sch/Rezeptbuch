FROM python:3.15

WORKDIR /usr/src/app

COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /uvx /bin/
# The venv lives outside /usr/src/app so the dev bind mount doesn't hide it.
ENV UV_LOCKED=1 \
  UV_NO_CACHE=1 \
  UV_PYTHON_DOWNLOADS=never \
  UV_PROJECT_ENVIRONMENT=/opt/venv \
  PATH=/opt/venv/bin:${PATH}

RUN apt-get update \
  && apt-get install -y --no-install-recommends mariadb-client \
  && rm -rf /var/lib/apt/lists/*

COPY uv.lock pyproject.toml Readme.md /usr/src/app/
RUN uv sync --no-dev
# Fail the build if the production worker class can't load (dev deps aren't installed here).
RUN python -c "import gunicorn.workers.ggevent"

COPY . ./
CMD [ "./entrypoint.sh" ]