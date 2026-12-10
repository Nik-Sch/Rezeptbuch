# Automated deploy

Every push to `main` that passes CI does the following:
1. The `images` job builds `api`, `ui` and `proxy` and pushes them to `ghcr.io/nik-sch/rezeptbuch-<svc>:<sha>` (and `:main`).
2. The `deploy` job connects over ssh with a key that `authorized_keys` pins to [`deploy.sh`](deploy.sh).
3. `deploy.sh` syncs the checkout to `origin/main`, pulls `<sha>`, and runs `docker compose up -d --wait`, which fails
   unless the healthchecks pass. It then deletes every image tag of this stack except the current and previous one.

## Former beta channel
The Mantine UI was served on `beta.<host>` during its migration. The proxy now answers every `beta.*` request with a
301 to the same path on the stable host, so old links and installed beta apps keep working. Keep the `beta.<host>` DNS
record and its route in the host proxy for as long as those should work.

The ruleset on `integration/*` stays for future large migrations (stacked PRs into `integration/<name>`, one final PR
into `main`).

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
```sh
cd /home/niklas/rezeptbuch && TAG=$(git rev-parse HEAD~1) docker compose up -d   # or any sha with a pushed image
```
The previous deployed tag is still stored locally, so rolling back to it doesn't need a pull.
