# CLAUDE.md

Compact working notes for this repo (a recipe app: React client + Express SSR + Flask API).

## Layout
- `ui/client` — React + Vite + TypeScript SPA (Mantine UI). npm.
- `ui/server` — Express server (TS, ESM). Serves the built client and does **meta-tag injection** for SEO on `/recipes/*` and `/shoppingLists/*` (no React SSR). npm.
- `api` — Flask REST API, uv, Python ≥3.15. Raw SQL via `pymysql` (no ORM). Sessions/notifications/shopping-lists in Redis. Recipe `images` is a JSON list of names (first = main); the api deletes image files a save or delete leaves unused. `app.py` only builds the app (gunicorn `app:app`); code lives in `rezeptbuch/`: `routes/` (one blueprint per domain), `db/` (typed query functions on a per-request connection in `g`), `clients.py` (the redis clients, used directly in routes), `payloads.py` (pydantic request models, strict types) via `validation.body/args`, `models.py` (response models; dates stay RFC 822 for cached clients), `auth.py` (`@loginRequired`/`@writeAccess`/`@adminOnly`, user loaded once per request). Errors are always `{"message": str}`. Shopping lists and the stats beacon check only the session (no MySQL). Prefer inlining over one-line wrappers or single-use helpers. Tests patch module attributes (`db.recipes`, `clients.stats`); conftest has `db`, `login`, `redisMock` fixtures. `api_spec.yml`'s `components.schemas` are generated: after model changes run `uv run python openapi.py` (a test checks).
- Admin: `user.isAdmin` is only set by SQL; it unlocks the `/admin` page and `/api/admin/*` (users/groups, stats, shared lists, unique recipes). New users land in group 0 ("pending") until an admin assigns one.
- `proxy` — nginx; in the full stack it strips `/api/` → api, everything else → `ui`.
- `ci/` — assets for the e2e CI job (schema/seed SQL, standalone compose).

## Environment gotchas (read before building)
- **Node: the login-shell can be outdated.** Always `. ~/.nvm/nvm.sh && nvm use 24` before any npm/build (CI uses Node 24). Running npm under v12 silently rewrites `package-lock.json` to the legacy format.
- **Pyright is a Node tool** — run it under Node 24 too (`nvm use 24 && uv run pyright`), else it crashes with old-node syntax errors (not real type errors).
- **Docker builds need outbound network** (daemon DNS). If containers can't resolve hosts, `apk add` / `uv sync` fail with `bad address` and you can't rebuild the `ui`/`api` images — ask the user, he can fix it. When network is healthy, `docker compose -f docker-compose-dev.yml up -d --build` rebuilds the whole stack fine (incl. the `ui` image's `apk add chromium`, a leftover that's unused by the Vite build but harmless).
- **Direct-loading `/recipes/<id>` or `/recipes/new` hits the SSR meta-injection route**, which fetches the recipe from the api and 404s if it doesn't exist (so a full-page load of `/recipes/new` 404s). Reach the new-recipe page by client-side navigation. Vite doesn't replicate this, so tests that pass under Vite can still 404 against the real stack — validate against `:3040` when it matters.

## Run the stack
```
docker compose -f docker-compose-dev.yml up -d   # db, redis, api, ui, proxy → http://localhost:3040
```
The `ui` image shows `APP_VERSION` (CI: `#<merged PR> (<sha>)`; dev: `APP_VERSION=$(git rev-parse --short HEAD) docker compose -f docker-compose-dev.yml build ui`, else `unknown`); Vite builds read it from git (`<sha>-dirty` when uncommitted). E2E screenshots hide it via `e2e/screenshot.css`. Recreating the dev `api` container drops its image folder (no volume) and re-restores the DB from the backup repo.
Needs `db.env`, `api/.env`, `ui/.env` (gitignored; already present locally). MariaDB + Redis required.
The api restores its **DB schema from a private backup repo** (`$BACKUP_REPO`) on first start. Schema changes go in `api/migrations.py`: applied at api start, each one detects its own state (the `version` table's prod value is unknown, don't rely on it). `ci/schema.sql` is a pre-migration dump, so CI exercises the migrations.

## Per-project commands
- client: `npm run build` (`tsc && vite build`), `lint`, `format:check`, `start` (Vite :5173, proxies `/api`→:3040).
- server: `npm run build` (`tsc`), `lint`, `format:check`.
- api: `uv sync`; CI gates = `uv run ruff format --check . && ruff check . && pyright && pytest`; pyright is `strict` (tests relax the unknown-parameter rules). After dep bumps, run `ruff format .`/`ruff check --fix .` to apply, then `uv lock`. Docker images and CI set `UV_LOCKED=1`, so a stale `uv.lock` fails the build — always commit the re-locked file. The images install into `/opt/venv` (outside the dev bind mount).

## E2E / visual tests (`ui/client/e2e`, see its README)
- Playwright, two projects: **desktop** (1280×1100) and **mobile** (390×1100, `mobile.spec.ts`). Below Mantine's `md` (992px) the shell shows a header + drawer (`useMobile()`); below `sm` pages stack to one column.
- Run in the **pinned Playwright Linux image** so screenshots match CI:
  ```
  docker run --rm --network host -v "$PWD":/work -w /work \
    -e E2E_BASE_URL=http://localhost:5173 \
    mcr.microsoft.com/playwright:v1.64.1-jammy npx playwright test [--update-snapshots]
  ```
  Files are written as root → `sudo chown -R "$(id -u):$(id -g)" e2e` after.
  Plain `--update-snapshots` rewrites only failing shots, and the default per-pixel threshold passes
  palette shifts (e.g. gray tones) → use `--update-snapshots=all` after colour changes.
- `global-setup.ts` registers a test user + seeds recipes/shopping-list **via the API** (idempotent); auth state saved to `e2e/.auth/`.
- **Determinism rules learned the hard way:**
  - Screenshots use a **fixed viewport, not `fullPage`** — `fullPage` height varied by 1px across backends and Playwright hard-fails on any size mismatch.
  - Recipe **dates** are masked (server-set; vary per run) — the magenta block is intentional.
  - Recipe **thumbnails** depend on `category.id` via `categoryImageMap` (ids 1–34); `ci/seed.sql` sets `category` auto-increment to 1000 so seeded recipes always use the generic `noRecipe` image.
  - `maxDiffPixelRatio: 0.03` absorbs sub-pixel noise between the local (prebuilt) and CI (fresh-built) backends, amplified on high-DPR mobile.

## CI (`.github/workflows/ci.yml`)
Jobs: `ui` (client+server lint/build/format), `python-api` (3.15 lint/type/format/test), and **`e2e`** — brings up a self-contained backend from `ci/docker-compose.ci.yml` (schema-seeded ephemeral MariaDB via `ci/schema.sql`+`ci/seed.sql`; placeholder `ui` so nginx starts), serves the client with Vite, runs Playwright in the pinned image.
On green pushes to `main`, `images` pushes `ghcr.io/nik-sch/rezeptbuch-{api,ui,proxy}:<sha>` and `deploy` ssh-triggers `deploy/deploy.sh` on the server (see `deploy/README.md`). Prod `docker-compose.yml` therefore uses `image:` (tag `${TAG}`), not `build:`. Beta channel: green pushes to `integration/mantine` build only `ui` and deploy it as `ui-beta` (`deploy.sh <sha> beta`, tag `${BETA_TAG}`), which the proxy serves on `beta.*` hosts; dev/CI compose alias `ui` as `ui-beta`.

## Conventions
- Branch + PR for changes; **don't merge** — the maintainer approves/merges. Large migrations use a protected integration branch `integration/<name>` (stacked PRs into it, rebase/merge allowed; one final PR into `main`, which is squash-only).
- UI: Mantine 9 with Blueprint's colours (`src/theme.ts`: BP slate `gray`/`dark` scales and intent colours, light body #f6f7f9, filled `orange` = BP warning; shapes stay Mantine's), CSS modules + `postcss-preset-mantine` (breakpoint variables like `$mantine-breakpoint-md` via `postcss-simple-vars`), `@tabler/icons-react`. Pages fill the shell's header/navbar through `ShellHeader`/`ShellNavbar` (`components/layout`). Confirms are `@mantine/modals` `openConfirmModal`, toasts go through `util/notify`. Lists of lines (ingredients, shopping items) use `helpers/LineListEditor`.
- Dependency upgrades done in waves. One upgrade remains deliberately deferred: **eslint stays 9** (eslint-plugin-react has no eslint-10-compatible release — eslint 10 crashes it via removed `context.getFilename()`). `@typescript-eslint/no-deprecated` is now `error`.
- `react-router` is a direct client dep only to keep it deduped: `react-router-prompt` peers on `react-router >=7`, so without it npm nests react-router 8 and the app crashes with `useBlocker must be used within a data router`. TS 7 is blocked too (typescript-eslint peers `typescript <6.1`).
- TS 6: `moduleResolution: "node"` is deprecated → client uses `bundler`, server uses `nodenext` (relative imports need `.js`, and `outDir` requires explicit `rootDir`).
