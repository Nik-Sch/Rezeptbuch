# Automated deploy

Every push to `main` that passes CI does the following:
1. The `images` job builds `api`, `ui` and `proxy` and pushes them to `ghcr.io/nik-sch/rezeptbuch-<svc>:<sha>` (and `:main`).
2. The `deploy` job connects over ssh with a key that `authorized_keys` pins to [`deploy.sh`](deploy.sh).
3. `deploy.sh` syncs the checkout to `origin/main`, pulls `<sha>`, and runs `docker compose up -d --wait`, which fails
   unless the healthchecks pass. It then deletes every image tag of this stack except the current and previous one.

## Beta channel
While the next UI is built on the `mantine` branch, it is served on `beta.<host>` next to the stable UI. Both use the same api, db and redis; logins are per host.
- The proxy sends hosts starting with `beta.` to the `ui-beta` service and everything else to `ui`. `/api/` goes to the api for both.
- Every green push to `mantine` builds only the `ui` image (`:<sha>` and `:beta`). `beta-deploy` then sends `<sha> beta` over the same key.
- `deploy.sh <sha> beta` updates only `ui-beta` (no git sync) and stores the tag in `.deployed-beta-tag`. A normal deploy reuses that tag, so it doesn't reset `ui-beta` to `:main`.
- The stable UI shows a dismissible "try the new design" banner and a menu link to the same page on `beta.<host>`. Both are hidden on `localhost`, IPs and `beta.*`.

One-time setup:
- The `mantine` branch is protected so that only the maintainer can push or merge into it. This has to be in place **before** the next step, because anything merged there gets the deploy key.
- The `production` environment allows deployments from `main` and `mantine`.
- DNS, plus a route and TLS certificate in the host proxy, for `beta.<host>` → the `rezeptbuch` container.

## One-time setup

**GitHub** (repo → Settings):
- Environment `production` exists and only accepts deployments from `main`.
- Add these as **environment** secrets, not repo secrets, so that a workflow on any other branch can't read them:
  - `DEPLOY_SSH_KEY`: the private key from `ssh-keygen -t ed25519 -f deploy_key -N '' -C github-deploy`
  - `DEPLOY_KNOWN_HOSTS`: the output of `ssh-keyscan <host>`
  - `DEPLOY_TARGET`: `<user>@<host>`

**Server:**
- In the checkout's user's `~/.ssh/authorized_keys`, add:
  `command="/home/niklas/rezeptbuch/deploy/deploy.sh",restrict ssh-ed25519 AAAA… github-deploy`
- The checkout must be able to `git fetch` without an ssh agent, so use the https remote:
  `git remote set-url origin https://github.com/Nik-Sch/Rezeptbuch.git`
- Keep the checkout clean. `deploy.sh` runs `git reset --hard`. That doesn't touch untracked files such as the `.env` files and `db.env`.
- The packages should inherit public visibility from the repo. If one is private, either run `docker login ghcr.io` once with a
  PAT that has `read:packages`, or set the package to public.

## Rollback
The beta UI: `cd /home/niklas/rezeptbuch && TAG=$(cat .deployed-tag) BETA_TAG=<sha> docker compose up -d --no-deps ui-beta`.

The stable stack:
```sh
cd /home/niklas/rezeptbuch && TAG=$(git rev-parse HEAD~1) BETA_TAG=$(cat .deployed-beta-tag) docker compose up -d   # or any sha with a pushed image
```
The previous deployed tag is still stored locally, so rolling back to it doesn't need a pull.
